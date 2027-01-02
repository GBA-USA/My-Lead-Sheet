import { codeView, liveCode, storeCode } from "./codes";
import { callerOrNobody, currentGuest, signedIn, userById, type Context, type Person, type Reply, type Route } from "./directory-http";
import { guestCookie, isGuestId, signGuest } from "./guest-session";
import { fromRoom, Refused, roomRefused as refused } from "./refused";
import { addColumns } from "./room-chat";
import { gigIdIn, gigRow } from "./room-gig";
import { bandIdIn, bandRoom, roomOf, shutOut, type RoomStore } from "./room-members";
import { randomBytes, sha256, toBase64Url, utf8 } from "./bytes";
import { admitGuestCall } from "./usage-limits";

/**
 * Guest passes (PLAN.md 7.14): a fill-in player who isn't in the band follows one gig for 7 days from accepting the pass.
 * A guest is never a `members` row, so everything that reasons over membership stays closed to them. `inRoom` lets a
 * guest in only where its caller asks for it, by the pass's gig or by one of the two switches. A pass with `walk_in` 1 came
 * from a scanned setlist code instead of the admin (worker/setlist-guest.ts), and ends with its gig.
 */

const PASS_ID = /^pass_[A-Za-z0-9_-]{22}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
/** An accepted pass lasts this many days from the moment it was accepted, whatever happens to its gig. */
export const PASS_DAYS = 7;
/**
 * An invite nobody has accepted stays open to the end of its gig's date on the latest clock any phone can be on
 * (UTC-12): the gig's UTC day start + 36 hours. The mirror of the UTC+14 rule in worker/room-gig.ts `dateIn`.
 */
const INVITE_PAST_GIG_START_MS = 36 * 60 * 60 * 1000;
const MAX_NAME = 40;
/** The key a phone with no account makes for one claim and sends again on a retry: 16 random bytes as base64url. */
const CLAIM_KEY = /^[A-Za-z0-9_-]{22}$/;
/** What a guest's chat messages are signed with when the admin left the pass's name blank. */
export const NAMELESS_GUEST = "Guest";

export type PassRow = {
  pass_id: string;
  gig_id: string;
  name: string;
  created_by: string;
  expires_at: number;
  revoked: 0 | 1;
  code_id: string;
  claimed_by: string | null;
  can_see_chat: 0 | 1;
  can_see_setlists: 0 | 1;
  /** The SHA-256 (base64url) of the claim key a phone with no account accepted the pass with, else null. */
  claim_key: string | null;
  /** When the pass was accepted, so it runs 7 days from then. Null for an invite, and for a pass accepted before this column. */
  claimed_at: number | null;
  /** 1 for a pass a scanned setlist code made. Null for every pass the admin made, and missing on a row read before the column. */
  walk_in?: 1 | null;
};

/** A pass as the admin's Guests screen lists it. `claimedName` comes from the Directory, which knows the account. */
export type GuestPassView = {
  passId: string;
  gigId: string;
  name: string;
  expiresAt: number;
  revoked: boolean;
  claimedBy: string | null;
  claimedName: string | null;
  /** When the pass was accepted, or null for an invite (and for a pass accepted before this was kept). */
  claimedAt: number | null;
  canSeeChat: boolean;
  canSeeSetlists: boolean;
};

/** What opening a pass shows before it is claimed: the gig and band by name, and when the pass ends. */
export type PassOpening = { bandId: string; gigId: string; gigName: string; bandName: string; expiresAt: number };

/** What the admin's phone sends to make a pass. The end is the Worker's: an `expiresAt` an older app sends is ignored. */
export type PassFields = { passId: string; gigId: string; name: string; canSeeChat: boolean; canSeeSetlists: boolean };

/**
 * Where a pass stands for the account holding it. An accepted pass ends only by its time or Revoke. A pass accepted
 * before `claimed_at` was kept still ends with its gig, as it did then.
 */
export type PassState = "live" | "revoked" | "ended";

/** Where the caller asks `inRoom` to let a guest in: one gig, any of their gigs, the band chat, or the band's setlists. */
export type GuestAccess = { gigId: string } | "gigs" | "chat" | "setlists";

/**
 * What a guest's gig view is told: the two switches as they stand, whether any live pass they hold here opens the band
 * chat or the band's setlists, and when their last live pass for the gig ends, so the phone closes the view then with
 * no pack to carry the end.
 */
export type GuestOpens = { canSeeChat: boolean; canSeeSetlists: boolean; expiresAt: number };

export type GuestMe = { role: "guest"; user_id: string; pass: PassRow };

/** A claim's answer, with who holds the pass now: the caller, or the guest a retried claim key already made. */
export type PassClaim = PassOpening & { holder: string };

export function createGuestTables(sql: SqlStorage) {
  sql.exec(`CREATE TABLE IF NOT EXISTS guest_passes (
    pass_id TEXT PRIMARY KEY, gig_id TEXT NOT NULL, name TEXT NOT NULL, created_by TEXT NOT NULL, expires_at INTEGER NOT NULL,
    revoked INTEGER NOT NULL DEFAULT 0, code_id TEXT NOT NULL, claimed_by TEXT, can_see_chat INTEGER NOT NULL, can_see_setlists INTEGER NOT NULL
  )`);
  addColumns(sql, "guest_passes", { claim_key: "TEXT", claimed_at: "INTEGER", walk_in: "INTEGER" });
}

/**
 * The Directory's guest phones: one row per guest id a pass was accepted with, never a `users` row. `version` is what the
 * `mls_guest` cookie must carry; `last_pass_end` is the latest end of any pass the guest accepted.
 */
export function createGuestIdentity(sql: SqlStorage) {
  sql.exec(`CREATE TABLE IF NOT EXISTS guests (guest_id TEXT PRIMARY KEY, version INTEGER NOT NULL, created_at INTEGER NOT NULL, last_pass_end INTEGER NOT NULL)`);
}

/** The Directory's note of which gigs each account holds a pass for, so the phone's live gigs and the share guard can find them. */
export function createGuestIndex(sql: SqlStorage) {
  sql.exec(`CREATE TABLE IF NOT EXISTS guest_gigs (user_id TEXT NOT NULL, band_id TEXT NOT NULL, gig_id TEXT NOT NULL, PRIMARY KEY (user_id, gig_id))`);
}

export const guestGigsOf = (sql: SqlStorage, userId: string) => sql.exec<{ band_id: string; gig_id: string }>(`SELECT band_id, gig_id FROM guest_gigs WHERE user_id = ?`, userId).toArray();
export const guestBandIdsOf = (sql: SqlStorage, userId: string) => [...new Set(guestGigsOf(sql, userId).map((row) => row.band_id))];

export const isWalkIn = (row: Pick<PassRow, "walk_in">) => row.walk_in === 1;

/** Whether a pass's gig still decides its end: every pass until it is accepted, one accepted before `claimed_at` was kept, and a walk-in's always. */
const followsGig = (row: Pick<PassRow, "claimed_at" | "walk_in">) => row.claimed_at === null || isWalkIn(row);

/** Where a pass stands at `now`. `gigStatus` is read only for a pass that `followsGig`; undefined is a gig that is gone. */
export const stateOf = (row: Pick<PassRow, "revoked" | "expires_at" | "claimed_at" | "walk_in">, gigStatus: string | undefined, now: number): PassState =>
  row.revoked ? "revoked" : row.expires_at <= now || (followsGig(row) && (gigStatus === undefined || gigStatus === "ended")) ? "ended" : "live";

/**
 * Every pass `userId` holds in this room, each with where it stands, the admin's before a walk-in's so the one that opens
 * more answers first. The gigs are read only for passes held, so a room's member tables alone answer someone with none.
 * `gigRow` ends a gig left idle first, so a walk-in never outlasts one.
 */
export function passesHeld(sql: SqlStorage, userId: string, now: number): { row: PassRow; state: PassState }[] {
  return sql
    .exec<PassRow>(`SELECT * FROM guest_passes WHERE claimed_by = ? ORDER BY walk_in IS 1, rowid`, userId)
    .toArray()
    .map((row) => ({ row, state: stateOf(row, followsGig(row) ? gigRow(sql, row.gig_id)?.status : "live", now) }));
}

const grants = (row: PassRow, access: GuestAccess) =>
  access === "gigs" ? true : access === "chat" ? row.can_see_chat === 1 : access === "setlists" ? row.can_see_setlists === 1 : row.gig_id === access.gigId;

/**
 * The guest `userId` is here for `access`, or the refusal they hear: the pass's own end for the gig it names, and for the
 * band chat once no pass of theirs is live (the newest that opened it, the word the room's close gives too), `guest` for
 * anything a pass does not open, and `not-a-member` for someone who holds no pass at all.
 */
export function guestIn(sql: SqlStorage, userId: string, access: GuestAccess | undefined, now: number): GuestMe {
  const held = passesHeld(sql, userId, now);
  if (held.length === 0) throw refused("not-a-member");
  const live = access && held.find((pass) => pass.state === "live" && grants(pass.row, access));
  if (live) return { role: "guest", user_id: userId, pass: live.row };
  const over =
    typeof access === "object"
      ? held.find((pass) => pass.row.gig_id === access.gigId)
      : access === "chat" && held.every((pass) => pass.state !== "live")
        ? held.filter((pass) => grants(pass.row, access)).at(-1)
        : undefined;
  if (over) throw refused(over.state === "revoked" ? "pass-revoked" : "pass-ended");
  throw refused("guest");
}

/** What the guest's live passes here open beyond the gig `me.pass` let them into, the same answer `inRoom` gives, so the gig view offers only what the room lets them read, and until when. */
export function guestOpens(sql: SqlStorage, me: GuestMe, now: number): GuestOpens {
  const live = passesHeld(sql, me.user_id, now).flatMap((pass) => (pass.state === "live" ? [pass.row] : []));
  const gig = { gigId: me.pass.gig_id };
  return {
    canSeeChat: live.some((row) => grants(row, "chat")),
    canSeeSetlists: live.some((row) => grants(row, "setlists")),
    expiresAt: Math.max(me.pass.expires_at, ...live.flatMap((row) => (grants(row, gig) ? [row.expires_at] : []))),
  };
}

/** A member as a guest sees them: first name only (PLAN.md 7.14). */
export const firstName = (displayName: string) => displayName.trim().split(/\s+/)[0];

/**
 * The name a guest phone's chat message is stored under: the name the admin gave the pass, or "Guest" when it has none.
 * The phone never names itself. An account keeps the name the Directory sent, as before.
 */
export function guestAuthor(sql: SqlStorage, author: Person, now: number): Person {
  if (!isGuestId(author.userId)) return author;
  const pass = passesHeld(sql, author.userId, now).find((held) => held.state === "live" && held.row.can_see_chat === 1);
  return { userId: author.userId, name: pass?.row.name || NAMELESS_GUEST };
}

/** Whether `userId` holds a live pass here, so the room's socket lets them in. */
export const holdsLivePass = (sql: SqlStorage, userId: string) => passesHeld(sql, userId, Date.now()).some((pass) => pass.state === "live");

/** The gigs `userId` follows as a guest now. */
export const liveGuestGigs = (sql: SqlStorage, userId: string) => new Set(passesHeld(sql, userId, Date.now()).flatMap((pass) => (pass.state === "live" ? [pass.row.gig_id] : [])));

/** Whether `userId` ever held a pass the admin made here. Tonight's charts stay the band's after the pass ends, so the share guard keeps asking. A walk-in never takes a chart into My Songs, so theirs don't count. */
export const everAGuest = (sql: SqlStorage, userId: string) => sql.exec(`SELECT 1 FROM guest_passes WHERE claimed_by = ? AND walk_in IS NOT 1 LIMIT 1`, userId).toArray().length > 0;

const viewOf = (row: PassRow): GuestPassView => ({
  passId: row.pass_id,
  gigId: row.gig_id,
  name: row.name,
  expiresAt: row.expires_at,
  revoked: row.revoked === 1,
  claimedBy: row.claimed_by,
  claimedName: null,
  claimedAt: row.claimed_at,
  canSeeChat: row.can_see_chat === 1,
  canSeeSetlists: row.can_see_setlists === 1,
});

const passRow = (sql: SqlStorage, passId: string) => sql.exec<PassRow>(`SELECT * FROM guest_passes WHERE pass_id = ?`, passId).toArray()[0];
const gigOf = (sql: SqlStorage, gigId: string) => sql.exec<{ name: string; status: string; date: string }>(`SELECT name, status, date FROM gigs WHERE gig_id = ?`, gigId).toArray()[0];

/** The account a pass makes a guest of: whoever holds it, unless they are in the band, since a member is never a guest. */
const guestHolding = (sql: SqlStorage, row: PassRow) => (row.claimed_by !== null && shutOut(sql, row.claimed_by) ? row.claimed_by : null);

/**
 * A pass `userId` may open now, or a phone with no identity yet when `userId` is null. A band member is told they're in
 * the band. Someone else's pass says only that it is taken, before anything about its end.
 */
function usable(sql: SqlStorage, userId: string | null, passId: string, now: number): PassRow {
  const row = passRow(sql, passId);
  if (!row) throw refused("not-found");
  if (userId !== null && !shutOut(sql, userId)) throw refused("in-band");
  if (row.claimed_by !== null && row.claimed_by !== userId) throw refused("pass-claimed");
  const state = stateOf(row, followsGig(row) ? gigOf(sql, row.gig_id)?.status : "live", now);
  if (state !== "live") throw refused(state === "revoked" ? "pass-revoked" : "pass-ended");
  return row;
}

/** When an invite for the gig dated `gigDate` (`YYYY-MM-DD`) closes if nobody accepts it: the end of that date in UTC-12. */
export const inviteEnd = (gigDate: string) => Date.parse(`${gigDate}T00:00:00Z`) + INVITE_PAST_GIG_START_MS;

/** How long one day of a pass is: 24 hours, unless a check's Worker sets `GUEST_DAY_MS` (never set in worker/wrangler.jsonc). */
export const guestDayMs = (value: string | undefined) => Number(value) || DAY_MS;

/** Every user id here is trusted: only the Directory calls these, after it has checked the session. */
export const guestRoom = {
  /**
   * Only the admin makes a pass, for a gig not yet played. The Worker sets its end: the invite stays open until
   * `inviteEnd` of the gig's date, and accepting it starts its 7 days. Membership and admin are checked first, so a
   * non-admin always hears not-admin. The same pass id again hands back the pass already made,
   * so a retry makes no second pass.
   */
  create(band: RoomStore, adminId: string, fields: PassFields, codeId: string, now: number): { pass: GuestPassView; codeId: string; createdBy: string } {
    bandRoom.requireAdmin(band, adminId);
    const made = passRow(band.sql, fields.passId);
    if (made && (made.gig_id !== fields.gigId || isWalkIn(made))) throw new Refused("bad-request");
    if (!made) {
      const gig = gigOf(band.sql, fields.gigId);
      if (!gig) throw refused("not-found");
      if (gig.status === "ended") throw refused("gig-ended");
      const ends = inviteEnd(gig.date);
      if (ends <= now) throw refused("gig-ended");
      band.sql.exec(
        `INSERT INTO guest_passes (pass_id, gig_id, name, created_by, expires_at, revoked, code_id, claimed_by, can_see_chat, can_see_setlists) VALUES (?, ?, ?, ?, ?, 0, ?, NULL, ?, ?)`,
        fields.passId,
        fields.gigId,
        fields.name,
        adminId,
        ends,
        codeId,
        fields.canSeeChat ? 1 : 0,
        fields.canSeeSetlists ? 1 : 0,
      );
    }
    const row = passRow(band.sql, fields.passId);
    return { pass: viewOf(row), codeId: row.code_id, createdBy: row.created_by };
  },

  /** The passes the admin made. Whoever may end the set sees its walk-ins on their own list. */
  list(band: RoomStore, adminId: string, gigId: string): GuestPassView[] {
    bandRoom.requireAdmin(band, adminId);
    return band.sql.exec<PassRow>(`SELECT * FROM guest_passes WHERE gig_id = ? AND walk_in IS NOT 1 ORDER BY expires_at, rowid`, gigId).toArray().map(viewOf);
  },

  /**
   * Revoke ends the pass and replaces the gig secret (`secret_rev`), so a secret the guest's phone kept no longer joins
   * by QR. The pack rev goes up with it, so lineup phones fetch the new secret. Revoking again changes nothing.
   */
  revoke(band: RoomStore, adminId: string, passId: string): { pass: GuestPassView; codeId: string; guest: string | null } {
    bandRoom.requireAdmin(band, adminId);
    const row = passRow(band.sql, passId);
    if (!row || isWalkIn(row)) throw refused("not-found");
    if (!row.revoked) {
      band.sql.exec(`UPDATE guest_passes SET revoked = 1 WHERE pass_id = ?`, passId);
      band.sql.exec(`UPDATE gigs SET secret_rev = secret_rev + 1, rev = rev + 1, pack_rev = COALESCE(pack_rev, rev) + 1 WHERE gig_id = ?`, row.gig_id);
    }
    const after = passRow(band.sql, passId);
    return { pass: viewOf(after), codeId: after.code_id, guest: guestHolding(band.sql, after) };
  },

  open(band: RoomStore, userId: string | null, passId: string, now: number): PassOpening {
    const row = usable(band.sql, userId, passId, now);
    return { bandId: band.bandId, gigId: row.gig_id, gigName: gigOf(band.sql, row.gig_id).name, bandName: bandRoom.nameOf(band), expiresAt: row.expires_at };
  },

  /**
   * Binds the pass to the first account or guest phone that opens it, and starts its `PASS_DAYS` days of `dayMs` from
   * `now`. The read and the write are one step, so two phones opening one code at once can't both hold it. A phone with no account sends `keyHash`, the SHA-256 of its claim key,
   * which is kept with the pass: the same key again finds the guest it already made, so a claim whose answer was lost
   * is not then refused as `pass-claimed`.
   */
  claim(band: RoomStore, userId: string, passId: string, now: number, keyHash: string | null, dayMs: number): PassClaim {
    const row = passRow(band.sql, passId);
    const retried = row && keyHash !== null && row.claim_key === keyHash && row.claimed_by !== null && isGuestId(row.claimed_by) ? row.claimed_by : null;
    const holder = retried ?? userId;
    const opening = guestRoom.open(band, holder, passId, now);
    band.sql.exec(
      `UPDATE guest_passes SET claimed_by = ?, claim_key = ?, claimed_at = ?, expires_at = ? WHERE pass_id = ? AND claimed_by IS NULL`,
      holder,
      keyHash,
      now,
      now + PASS_DAYS * dayMs,
      passId,
    );
    return { ...opening, expiresAt: passRow(band.sql, passId).expires_at, holder };
  },

  /**
   * Hands every live pass guest `guestId` holds here to `accountId`, the account that guest just made, so they keep the
   * gig to the pass's own end. Only `claimed_by` changes: the end and `claimed_at` stay. A revoked or ended pass stays
   * with the guest id and is never brought back. An account in the band takes no pass, since a member is never a guest.
   * `gigIds` is every gig the account follows here on a live pass now, so a retry after a lost answer still lists the
   * gigs an earlier call moved.
   */
  keep(band: RoomStore, guestId: string, accountId: string, now: number): { moved: number; gigIds: string[] } {
    if (!isGuestId(guestId) || isGuestId(accountId)) throw new Refused("bad-request");
    if (!shutOut(band.sql, accountId)) return { moved: 0, gigIds: [] };
    const live = passesHeld(band.sql, guestId, now).filter((pass) => pass.state === "live");
    for (const { row } of live) band.sql.exec(`UPDATE guest_passes SET claimed_by = ? WHERE pass_id = ? AND claimed_by = ?`, accountId, row.pass_id, guestId);
    const gigIds = [...new Set(passesHeld(band.sql, accountId, now).flatMap((pass) => (pass.state === "live" ? [pass.row.gig_id] : [])))];
    return { moved: live.length, gigIds };
  },
};

export function passIdIn(value: unknown): string {
  if (typeof value !== "string" || !PASS_ID.test(value)) throw new Refused("bad-request");
  return value;
}

function fieldsIn(c: Context): PassFields {
  const { name, canSeeChat, canSeeSetlists } = c.body;
  const shown = name === undefined ? "" : typeof name === "string" ? name.trim().replace(/\s+/g, " ") : null;
  if (shown === null || shown.length > MAX_NAME) throw new Refused("bad-request");
  if (typeof canSeeChat !== "boolean" || typeof canSeeSetlists !== "boolean") throw new Refused("bad-request");
  return { passId: passIdIn(c.body.passId), gigId: gigIdIn(c.body.gigId), name: shown, canSeeChat, canSeeSetlists };
}

/** The admin sees who holds each pass by the name bandmates see. */
const named = (c: Context, pass: GuestPassView): GuestPassView => ({ ...pass, claimedName: pass.claimedBy ? (userById(c.sql, pass.claimedBy)?.display_name ?? null) : null });

/**
 * A guest code names the band and the pass. The phone never sees the pass id in it. The code's signature is checked
 * before any table, then each code may be opened or claimed 30 times a minute (`admitGuestCall`).
 */
async function passOf(c: Context) {
  const row = await liveCode(c.sql, c.env, c.body.code, c.now, { kind: "guest", refusal: "not-a-guest-code" });
  const admit = admitGuestCall(c.sql, row.code_id, c.now);
  if (!admit.admit) throw new Refused("busy", 429, { retryAfter: admit.retryAfter });
  const [bandId, passId] = row.target_id.split("/");
  return { room: roomOf(c, bandId), passId };
}

/** The claim key, when the body has one. Present but not 22 base64url characters is a bad request. */
export function claimKeyIn(value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value !== "string" || !CLAIM_KEY.test(value)) throw new Refused("bad-request");
  return value;
}

/** The `mls_guest` cookie emptied, once the guest's passes are the account's. Only the Worker clears it. */
const CLEARED_GUEST_COOKIE = guestCookie("").replace(/Max-Age=[0-9]+$/, "Max-Age=0");

/**
 * The Directory's half of a pass the Room just gave `holder`: the gig goes in their index, and a phone with no account
 * gets its `guests` row and the `mls_guest` cookie. Called only once the Room said yes, so a refused guest stores nothing.
 */
export async function admitGuest(c: Context, holder: string, opening: PassOpening): Promise<Reply> {
  c.sql.exec(`INSERT OR IGNORE INTO guest_gigs (user_id, band_id, gig_id) VALUES (?, ?, ?)`, holder, opening.bandId, opening.gigId);
  if (!isGuestId(holder)) return { body: opening };
  c.sql.exec(
    `INSERT INTO guests (guest_id, version, created_at, last_pass_end) VALUES (?, 1, ?, ?) ON CONFLICT (guest_id) DO UPDATE SET last_pass_end = max(last_pass_end, excluded.last_pass_end)`,
    holder,
    c.now,
    opening.expiresAt,
  );
  const { version } = c.sql.exec<{ version: number }>(`SELECT version FROM guests WHERE guest_id = ?`, holder).one();
  return { body: opening, cookies: [guestCookie(await signGuest(c.env.SESSION_SECRET, { guestId: holder, version, issuedAt: c.now }))] };
}

export const GUEST_ROUTES: Record<string, Route> = {
  /**
   * The pass and its code are made in one step, so a pass never goes out without its code. The link lasts until the
   * invite closes + 7 days, the longest an accepted pass can run (Dec 17 2026, Q1 option 2), so the link never
   * says "ended" while a pass is live; after that the app itself says the pass has ended.
   */
  async "POST /api/bands/guests/create"(c) {
    const bandId = bandIdIn(c.body);
    const user = signedIn(c);
    const fields = fieldsIn(c);
    const made = await fromRoom(roomOf(c, bandId).guestCreate(user.user_id, fields, toBase64Url(randomBytes(12)), c.now));
    const linkEnds = made.pass.expiresAt + (made.pass.claimedAt === null ? PASS_DAYS * guestDayMs(c.env.GUEST_DAY_MS) : 0);
    const code = storeCode(c, { code_id: made.codeId, kind: "guest", target_id: `${bandId}/${made.pass.passId}`, created_by: made.createdBy, expires_at: linkEnds });
    return { body: { pass: named(c, made.pass), ...(await codeView(c.env, code)) } };
  },

  async "POST /api/bands/guests/list"(c) {
    const bandId = bandIdIn(c.body);
    const passes = await fromRoom(roomOf(c, bandId).guestList(signedIn(c).user_id, gigIdIn(c.body.gigId)));
    return { body: { passes: passes.map((pass) => named(c, pass)) } };
  },

  async "POST /api/bands/guests/revoke"(c) {
    const bandId = bandIdIn(c.body);
    const revoked = await fromRoom(roomOf(c, bandId).guestRevoke(signedIn(c).user_id, passIdIn(c.body.passId)));
    c.sql.exec(`UPDATE codes SET stopped_at = coalesce(stopped_at, ?) WHERE code_id = ?`, c.now, revoked.codeId);
    return { body: { pass: named(c, revoked.pass) } };
  },

  /** Needs no identity: it answers only the band name, gig name and end, and `pass-claimed` unless the caller holds the pass. */
  async "POST /api/guest/open"(c) {
    const me = callerOrNobody(c)?.id ?? null;
    const { room, passId } = await passOf(c);
    return { body: await fromRoom(room.guestOpen(me, passId, c.now)) };
  },

  /**
   * An account claims as before. A guest phone claims with its cookie. A phone with neither must send a `claimKey`: the
   * Directory draws a guest id, the Room claims the pass for it, and only then does `admitGuest` store anything.
   */
  async "POST /api/guest/claim"(c) {
    const me = callerOrNobody(c);
    const key = claimKeyIn(c.body.claimKey);
    if (me === null && key === null) throw new Refused("bad-request");
    const { room, passId } = await passOf(c);
    const keyHash = me?.kind === "account" || key === null ? null : toBase64Url(await sha256(utf8(key)));
    const claimed = await fromRoom(room.guestClaim(me?.id ?? `guest_${toBase64Url(randomBytes(16))}`, passId, c.now, keyHash));
    const { holder, ...opening } = claimed;
    return admitGuest(c, holder, opening);
  },

  /**
   * A guest who makes an account while a pass is live keeps that gig under the account until the pass's own end
   * (docs/PLAN-signin-guest.md 3.6). The proof is both cookies in one request: a current session, and the guest cookie
   * of the phone that accepted the pass. Each band's Room moves only passes live now. The guest's index rows and
   * `guests` row then go, and the guest cookie is cleared. A guest already kept, or with nothing live, moves nothing
   * and answers `{ moved: 0 }`, so a retry or a second tab is safe.
   */
  async "POST /api/guest/keep"(c) {
    const accountId = signedIn(c).user_id;
    if (c.guest === null) throw new Refused("bad-request");
    const guestId = c.guest.guestId;
    if (currentGuest(c.sql, c.guest) === null) return { body: { moved: 0 }, cookies: [CLEARED_GUEST_COOKIE] };
    const bandIds = [...new Set(guestGigsOf(c.sql, guestId).map((row) => row.band_id))];
    const kept = await Promise.all(bandIds.map(async (bandId) => ({ bandId, ...(await fromRoom(roomOf(c, bandId).guestKeep(guestId, accountId, c.now))) })));
    const account = signedIn(c).user_id;
    for (const { bandId, gigIds } of kept) for (const gigId of gigIds) c.sql.exec(`INSERT OR IGNORE INTO guest_gigs (user_id, band_id, gig_id) VALUES (?, ?, ?)`, account, bandId, gigId);
    c.sql.exec(`DELETE FROM guest_gigs WHERE user_id = ?`, guestId);
    c.sql.exec(`DELETE FROM guests WHERE guest_id = ?`, guestId);
    return { body: { moved: kept.reduce((sum, band) => sum + band.moved, 0) }, cookies: [CLEARED_GUEST_COOKIE] };
  },
};
