import { toBase64Url, randomBytes, sha256, utf8 } from "./bytes";
import { liveCode } from "./codes";
import { callerOrNobody, signedIn, type Context, type Route } from "./directory-http";
import { dropHidden, fromRoom, Refused, roomRefused as refused } from "./refused";
import { countUse, networkCounter, requireRoom, setlistCodeJoins, takeRoom } from "./request-limits";
import { gigIdIn, gigRow, mayEnd } from "./room-gig";
import { admitGuest, claimKeyIn, guestDayMs, isWalkIn, NAMELESS_GUEST, passesHeld, passIdIn, type PassRow } from "./room-guest";
import { bandIdIn, bandRoom, hasMeta, inRoom, roomOf, shutOut, type RoomStore } from "./room-members";

/**
 * Walk-ins: someone outside the band scans a band setlist's code and follows that setlist's Live session until it ends.
 * A walk-in is a guest pass (worker/room-guest.ts) with `walk_in` 1. It is made for the gig live at the scan, holds no
 * chat or setlist switch, and is over when that gig is, or after `WALK_IN_HOURS`.
 */

declare module "./index" {
  interface Env {
    /** "1" lets a band setlist code admit someone who is not in the band. Anything else: the code is for members only. */
    SETLIST_GUESTS?: string;
  }
}

/** A Live session nobody ended lets its walk-ins go after this long. */
const WALK_IN_HOURS = 6;
/** How often a waiting phone asks whether the set has started. */
const LOOK_EVERY_MS = 15_000;
/** A guest phone's cookie lasts 8 days, so nothing points at a guest whose last pass ended longer ago than that. */
const KEPT_DAYS = 8;
const MAX_NAME = 40;
const WALK_IN_SOCKETS = 3;
const WALK_IN_MAX_CHARS = 2000;
/** What a walk-in's phone sends to follow along. The last two are answered with their refusal. */
const WALK_IN_SENDS: ReadonlySet<unknown> = new Set(["time", "join-gig", "gig-state", "gig-op", "gig-start"]);

/** What a scanned code shows before anyone joins. */
type Look = { bandName: string; setlistName: string; live: boolean; member: boolean };
/** One scan. `keyHash` is the SHA-256 of the claim key of a phone with no identity, which `holder` was just drawn for. */
export type Scan = { setlistId: string; maker: string; codeId: string; holder: string; name: string; keyHash: string | null };
type Joined = { bandId: string; gigId: string; gigName: string; bandName: string; expiresAt: number; walkIn: boolean };
export type WalkInView = { passId: string; name: string; joinedAt: number | null; here: boolean };

const setlistName = (sql: SqlStorage, setlistId: string) => sql.exec<{ name: string }>(`SELECT name FROM band_setlists WHERE setlist_id = ?`, setlistId).toArray()[0]?.name;

/** The setlist's Live session now. A planned gig can be live beside it, and then the one started last is the one on stage. */
function liveGig(sql: SqlStorage, setlistId: string) {
  const open = sql.exec<{ gig_id: string }>(`SELECT gig_id FROM gigs WHERE setlist_id = ? AND state IS NOT NULL AND status != 'ended'`, setlistId).toArray();
  return open
    .map((row) => gigRow(sql, row.gig_id))
    .filter((row) => row.status === "live")
    .sort((a, b) => (b.started_at ?? 0) - (a.started_at ?? 0))[0];
}

/** The gig, for a member who may end it. */
function endable(band: RoomStore, userId: string, gigId: string) {
  const { me } = inRoom(band.sql, userId);
  const gig = gigRow(band.sql, gigId);
  if (!gig) throw refused("not-found");
  if (!mayEnd(gig, me.role === "admin", userId)) throw refused("not-allowed");
  return gig;
}

/** Whether `userId` is in this room only as a walk-in: outside the band, with no live pass of another kind. */
function walksIn(sql: SqlStorage, userId: string, now: number): boolean {
  if (!shutOut(sql, userId)) return false;
  const held = passesHeld(sql, userId, now);
  return held.some(({ row }) => isWalkIn(row)) && !held.some(({ row, state }) => state === "live" && !isWalkIn(row));
}

/** Every user id here is trusted: only the Directory and the Room's own sockets call these. */
export const walkInRoom = {
  /** A code works only while the member who made it is in the band, and its setlist is there. */
  look(band: RoomStore, maker: string, setlistId: string, userId: string | null): Look {
    const { sql } = band;
    if (!hasMeta(sql) || shutOut(sql, maker)) throw refused("code-stopped");
    const name = setlistName(sql, setlistId);
    if (name === undefined) throw refused("not-found");
    return { bandName: bandRoom.nameOf(band), setlistName: name, live: liveGig(sql, setlistId) !== undefined, member: userId !== null && !shutOut(sql, userId) };
  },

  /**
   * The caller's pass for the setlist's live gig, or null when nothing is live. Someone who holds a live pass for it
   * already keeps that one, a 7-day pass included, so a repeat or a retry with the same claim key makes no second pass.
   * A walk-in whose hours ran out while the set is still on gets them again on the same pass.
   */
  join(band: RoomStore, scan: Scan, dayMs: number, now: number): (Joined & { holder: string }) | null {
    const { sql } = band;
    const { bandName, member } = walkInRoom.look(band, scan.maker, scan.setlistId, scan.holder);
    if (member) throw refused("in-band");
    const gig = liveGig(sql, scan.setlistId);
    if (!gig) return null;
    const retried = sql
      .exec<{ claimed_by: string }>(`SELECT claimed_by FROM guest_passes WHERE gig_id = ? AND walk_in = 1 AND claim_key = ? AND substr(claimed_by, 1, 6) = 'guest_'`, gig.gig_id, scan.keyHash)
      .toArray()[0];
    const holder = retried?.claimed_by ?? scan.holder;
    const held = passesHeld(sql, holder, now).filter(({ row }) => row.gig_id === gig.gig_id);
    const answer = (row: Pick<PassRow, "expires_at" | "walk_in">) => ({ bandId: band.bandId, gigId: gig.gig_id, gigName: gig.name, bandName, expiresAt: row.expires_at, walkIn: isWalkIn(row), holder });
    const live = held.find(({ state }) => state === "live");
    if (live) return answer(live.row);
    if (held.some(({ state }) => state === "revoked")) throw refused("pass-revoked");
    const expires_at = now + Math.round((WALK_IN_HOURS * dayMs) / 24);
    const ranOut = held.find(({ row }) => isWalkIn(row));
    if (ranOut) sql.exec(`UPDATE guest_passes SET expires_at = ? WHERE pass_id = ?`, expires_at, ranOut.row.pass_id);
    else
      sql.exec(
        `INSERT INTO guest_passes (pass_id, gig_id, name, created_by, expires_at, revoked, code_id, claimed_by, can_see_chat, can_see_setlists, claim_key, claimed_at, walk_in)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, 0, 0, ?, ?, 1)`,
        `pass_${toBase64Url(randomBytes(16))}`,
        gig.gig_id,
        scan.name,
        scan.maker,
        expires_at,
        scan.codeId,
        holder,
        scan.keyHash,
        now,
      );
    sql.exec(`DELETE FROM guest_passes WHERE walk_in = 1 AND expires_at < ? AND substr(claimed_by, 1, 6) = 'guest_'`, now - KEPT_DAYS * dayMs);
    return answer({ expires_at, walk_in: 1 });
  },

  /** The walk-ins following the gig now, first in first. `here` holds the ids with an open socket in it. */
  list(band: RoomStore, userId: string, gigId: string, here: ReadonlySet<string>, now: number): WalkInView[] {
    endable(band, userId, gigId);
    const ids = band.sql.exec<{ claimed_by: string }>(`SELECT DISTINCT claimed_by FROM guest_passes WHERE gig_id = ? AND walk_in = 1`, gigId).toArray();
    return ids
      .filter(({ claimed_by }) => shutOut(band.sql, claimed_by))
      .flatMap(({ claimed_by }) => passesHeld(band.sql, claimed_by, now))
      .filter(({ row, state }) => state === "live" && isWalkIn(row) && row.gig_id === gigId)
      .map(({ row }) => ({ passId: row.pass_id, name: row.name, joinedAt: row.claimed_at, here: here.has(row.claimed_by!) }))
      .sort((a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0));
  },

  /**
   * Takes one walk-in out of this gig and returns who it was. The gig's secret and pack stay as they are, since a
   * walk-in never had the secret, so no player downloads anything again. Removing them twice changes nothing.
   */
  remove(band: RoomStore, userId: string, gigId: string, passId: string): string {
    endable(band, userId, gigId);
    const row = band.sql.exec<{ claimed_by: string }>(`SELECT claimed_by FROM guest_passes WHERE pass_id = ? AND gig_id = ? AND walk_in = 1`, passId, gigId).toArray()[0];
    if (!row) throw refused("not-found");
    band.sql.exec(`UPDATE guest_passes SET revoked = 1 WHERE gig_id = ? AND claimed_by = ? AND walk_in = 1`, gigId, row.claimed_by);
    return row.claimed_by;
  },

  /** An admin may reset a setlist's code, and so may whoever may end its Live session now. */
  requireReset(band: RoomStore, userId: string, setlistId: string) {
    const { me } = inRoom(band.sql, userId);
    const gig = liveGig(band.sql, setlistId);
    if (me.role !== "admin" && !(gig && mayEnd(gig, false, userId))) throw refused("not-allowed");
    if (setlistName(band.sql, setlistId) === undefined) throw refused("not-found");
  },

  walksIn,

  /** Whether the Room drops this message unread: a walk-in's phone only follows, in short messages. */
  drops: (sql: SqlStorage, userId: string, message: string | ArrayBuffer, kind: unknown) =>
    (tooLongForWalkIn(message) || !WALK_IN_SENDS.has(kind)) && walksIn(sql, userId, Date.now()),

  /** Of one person's open sockets in a gig, oldest first, the ones to close. Only a walk-in has a limit. */
  tooMany: <T>(sql: SqlStorage, userId: string, oldestFirst: T[]): T[] =>
    oldestFirst.length > WALK_IN_SOCKETS && walksIn(sql, userId, Date.now()) ? oldestFirst.slice(0, -WALK_IN_SOCKETS) : [],
};

export const tooLongForWalkIn = (message: string | ArrayBuffer) => (typeof message === "string" ? message.length : message.byteLength) > WALK_IN_MAX_CHARS;

const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

/** The name a guest typed, as the leader sees it: one line, no hidden or control characters, at most 40 characters with no emoji cut in half. */
function guestNameIn(value: unknown): string {
  if (value !== undefined && typeof value !== "string") throw new Refused("bad-request");
  const text = dropHidden((value ?? "").slice(0, MAX_NAME * 20))
    .replace(/\p{Cs}/gu, "")
    .replace(/\p{Cc}/gu, (control) => (/\s/.test(control) ? " " : ""))
    .replace(/\s+/g, " ")
    .trim();
  let name = "";
  for (const { segment } of graphemes.segment(text)) {
    if (name.length + segment.length > MAX_NAME) break;
    name += segment;
  }
  return name.trim() || NAMELESS_GUEST;
}

function setlistIdIn(value: unknown): string {
  if (typeof value !== "string" || !value || value.length > 64 || value.includes("/")) throw new Refused("bad-request");
  return value;
}

/** The scanned code, checked before any table is read, and the band it names. */
async function scanned(c: Context) {
  const row = await liveCode(c.sql, c.env, c.body.code, c.now, { kind: "band-setlist", refusal: "not-a-setlist-code" });
  const [bandId, setlistId] = row.target_id.split("/");
  return { code: row, room: roomOf(c, bandId), setlistId };
}

function requireSwitch(c: Context) {
  if (c.env.SETLIST_GUESTS !== "1") throw refused("not-in-band");
}

const gigGuests = (c: Context) => {
  const bandId = bandIdIn(c.body);
  return { room: roomOf(c, bandId), gigId: gigIdIn(c.body.gigId), me: signedIn(c).user_id };
};

export const SETLIST_GUEST_ROUTES: Record<string, Route> = {
  /** Needs no identity, and names no person, song or id. */
  async "POST /api/guest/setlist/open"(c) {
    requireSwitch(c);
    const { code, room, setlistId } = await scanned(c);
    takeRoom(c, await networkCounter(c, "setlist-look"));
    const look = await fromRoom(room.setlistLook(code.created_by, setlistId, callerOrNobody(c)?.id ?? null));
    return { body: { ...look, lookEveryMs: LOOK_EVERY_MS } };
  },

  /**
   * An account joins under its own name, and a guest phone with its cookie. A phone with neither must send a `claimKey`,
   * as it does to accept a guest pass. A refused join stores nothing but its count.
   */
  async "POST /api/guest/setlist/join"(c) {
    requireSwitch(c);
    const typed = guestNameIn(c.body.name);
    const key = claimKeyIn(c.body.claimKey);
    const { code, room, setlistId } = await scanned(c);
    const me = callerOrNobody(c);
    if (me === null && key === null) throw new Refused("bad-request");
    const look = await fromRoom(room.setlistLook(code.created_by, setlistId, me?.id ?? null));
    const [network, joins] = [await networkCounter(c, "setlist-join"), await setlistCodeJoins(c, code.code_id)];
    requireRoom(c, joins);
    takeRoom(c, network);
    countUse(c, joins);
    if (look.member) throw refused("in-band");
    const joined = await fromRoom(
      room.setlistJoin(
        {
          setlistId,
          maker: code.created_by,
          codeId: code.code_id,
          holder: me?.id ?? `guest_${toBase64Url(randomBytes(16))}`,
          name: me?.kind === "account" ? guestNameIn(me.name) : typed,
          keyHash: me === null ? toBase64Url(await sha256(utf8(key!))) : null,
        },
        c.now,
      ),
    );
    if (!joined) throw new Refused("not-live", 409);
    const { holder, ...opening } = joined;
    const reply = await admitGuest(c, holder, opening);
    sweepGuests(c);
    return reply;
  },

  async "POST /api/bands/gig/guests"(c) {
    const { room, gigId, me } = gigGuests(c);
    return { body: { guests: await fromRoom(room.walkIns(me, gigId)) } };
  },

  async "POST /api/bands/gig/guests/remove"(c) {
    const { room, gigId, me } = gigGuests(c);
    return { body: { guests: await fromRoom(room.walkInRemove(me, gigId, passIdIn(c.body.passId))) } };
  },

  /** Stops every member's code for the setlist, so no copy of it, printed or sent, lets anyone else in. Guests already in stay. */
  async "POST /api/bands/setlist-code/reset"(c) {
    const bandId = bandIdIn(c.body);
    const setlistId = setlistIdIn(c.body.setlistId);
    await fromRoom(roomOf(c, bandId).requireCodeReset(signedIn(c).user_id, setlistId));
    c.sql.exec(`UPDATE codes SET stopped_at = ? WHERE kind = 'band-setlist' AND target_id = ? AND stopped_at IS NULL`, c.now, `${bandId}/${setlistId}`);
    return { body: { ok: true } };
  },
};

/** Forgets every guest phone whose last pass ended over `KEPT_DAYS` ago. */
function sweepGuests(c: Context) {
  const before = c.now - KEPT_DAYS * guestDayMs(c.env.GUEST_DAY_MS);
  c.sql.exec(`DELETE FROM guest_gigs WHERE user_id IN (SELECT guest_id FROM guests WHERE last_pass_end < ?)`, before);
  c.sql.exec(`DELETE FROM guests WHERE last_pass_end < ?`, before);
}
