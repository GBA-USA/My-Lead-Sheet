import { DurableObject } from "cloudflare:workers";
import { NOT_A_MEMBER_CLOSE, type ChatMessage } from "../src/chat-model";
import { anyBeat, asBuildId, BEAT, nextLookAt, QUIET_AFTER_MS, rosterKey, rosterRows, type Roster, type RosterAsk, type UpdateNow, type UpdateRefused } from "../src/gig-check-in-model";
import { GIG_SEND_MAX_CHARS, asGigSend, type GigCopy, type GigRefused, type GigSend } from "../src/leader-fanout";
import { NOT_ON_LINEUP_CLOSE, type GigPeers, type Hello, type JoinGig, type OnLineup } from "../src/links/link";
import type { Person } from "./directory-http";
import type { Env } from "./index";
import { handleBackup, myLibraryPerAccount, selfRoomId } from "./room-backup";
import { SYNC_ROOM } from "./codes";
import { chatRoom, createChatTables, type Card, type Posted } from "./room-chat";
import { exportBand, importBandFile } from "./room-export";
import { bandLibrary, createLibraryTables, selfCopies, type SentSetlist, type SetlistFields, type SetlistSend, type SetlistShare, type SongChange, type SongShare } from "./room-library";
import { createGigTables, gigRoom, type GigFields, type LineupAsk, type LiveFields } from "./room-gig";
import { createGuestTables, guestAuthor, guestDayMs, guestRoom, liveGuestGigs, type PassFields } from "./room-guest";
import { gigRelay } from "./room-relay";
import { bandRoom, createMemberTables, hasMeta, readsChat, shutOut } from "./room-members";
import { createNoteTables, noteRoom, type NoteFields } from "./room-notes";
import { Refused } from "./refused";
import type { RouteChoice } from "../src/routes";
import { tooLongForWalkIn, walkInRoom, type Scan } from "./setlist-guest";
import type { StoredShare } from "./share-guard";

/** `link` carries the server route (src/links/server-link.ts); `intro` carries the introductions that make a data channel. */
const RELAYED = ["intro", "ping", "pong", "link"] as const;
type RelayKind = (typeof RELAYED)[number];

/**
 * `gig-state` asks for the room's copy of the gig's state; `gig-op` and `gig-start` carry the leader's new state. Both
 * messages that attach a socket to a gig carry the version id its phone runs, null when it sent none or a bad one, and
 * whether that version runs the band on the Room's clock.
 */
type OnPhone = { build: string | null; roomClock: boolean };
type Inbound =
  | { kind: RelayKind; to: string; body: unknown }
  | (JoinGig & OnPhone)
  | ({ kind: "gig-state"; gigId: string } & OnPhone)
  | GigSend
  | RosterAsk
  | UpdateNow;

/** A clock ping. `n` and `t0` are the phone's own and come back untouched. */
type TimePing = { n: number; t0: number };

/** `quietMs` is how long ago the leader's phone was last heard, null when no phone of theirs is in the gig. */
type LeaderStand = { state: "answering" | "quiet" | "dropped"; quietMs: number | null };

type Outbound =
  | Hello
  | ({ kind: "time"; at: number } & TimePing)
  | ({ kind: "leader-presence"; gigId: string; leader: string } & LeaderStand)
  | { kind: RelayKind; from: string; body: unknown; rx: number; tx: number }
  | { kind: "message"; message: ChatMessage }
  | GigPeers
  | GigCopy
  | GigRefused
  | OnLineup
  | Roster
  | UpdateNow
  | UpdateRefused
  | { kind: "lineup-asks"; gigId: string; asks: LineupAsk[] }
  | { kind: "error"; error: "bad-message" | "no-peer" | "not-on-lineup"; to?: string };

/**
 * What a socket carries across hibernation: its session version, the gig it joined (and when its phone opened it) once
 * the lineup check passed, and a fingerprint of the last roster sent to it, so an unchanged roster is not sent again.
 * `build` is the version id its phone reported on attaching to the gig, and `roomClock` whether that version runs the
 * band on the Room's clock. `asked` marks a leader's socket that asked the
 * lineup to update, so a phone that joins later on another version is asked too; `told` marks a socket already sent that
 * ask, so the same socket joining again is not asked twice. Neither is ever stored in a table. `presenceKey` is the
 * leader's presence last sent to it, so it hears only a change.
 */
type Attachment = { version: number; sid?: string; gigId?: string; openedAt?: number; joinedAt?: number; rosterKey?: string; presenceKey?: string; build?: string | null; roomClock?: boolean; walkIn?: boolean; asked?: boolean; told?: boolean };

function parseJson(message: string | ArrayBuffer): Record<string, unknown> | null {
  if (typeof message !== "string") return null;
  try {
    const value: unknown = JSON.parse(message);
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const TIME_START = `{"kind":"time"`;
const TIME_MAX_CHARS = 256;

/** Whether a message is a clock ping, a broken one included, so a broken one is refused on the same free path. */
const isTime = (message: string | ArrayBuffer, value: Record<string, unknown> | null) =>
  value ? value.kind === "time" : typeof message === "string" && message.startsWith(TIME_START);

function asTimePing(message: string | ArrayBuffer, value: Record<string, unknown> | null): TimePing | null {
  if (typeof message !== "string" || message.length > TIME_MAX_CHARS || !value) return null;
  const { n, t0 } = value;
  return typeof n === "number" && Number.isFinite(n) && typeof t0 === "number" && Number.isFinite(t0) ? { n, t0 } : null;
}

const DROPPED_AFTER_MS = 30_000;

/**
 * Where the leader stands, from when each of their open sockets in the gig was last heard, and when that next changes if
 * none is heard again. Any one phone still answering is enough.
 */
function leaderStand(heard: readonly number[], now: number): LeaderStand & { changesAt: number | null } {
  if (heard.length === 0) return { state: "dropped", quietMs: null, changesAt: null };
  const last = Math.max(...heard);
  const quietMs = Math.max(0, now - last);
  if (quietMs < QUIET_AFTER_MS) return { state: "answering", quietMs, changesAt: last + QUIET_AFTER_MS };
  if (quietMs < DROPPED_AFTER_MS) return { state: "quiet", quietMs, changesAt: last + DROPPED_AFTER_MS };
  return { state: "dropped", quietMs, changesAt: null };
}

function parseInbound(message: string | ArrayBuffer, value: Record<string, unknown> | null): Inbound | null {
  if (typeof message !== "string" || !value) return null;
  const { kind, to, body, gigId, openedAt } = value;
  const onPhone = { build: asBuildId(value.build), roomClock: value.clock === "room" };
  if (kind === "gig-state") return typeof gigId === "string" ? { kind, gigId, ...onPhone } : null;
  if (kind === "roster-ask" || kind === "update-now") return typeof gigId === "string" ? { kind, gigId } : null;
  if (kind === "gig-op" || kind === "gig-start") return message.length <= GIG_SEND_MAX_CHARS ? asGigSend(value) : null;
  if (kind === "join-gig") return typeof gigId === "string" ? { kind, gigId, ...onPhone, ...(Number.isFinite(openedAt) ? { openedAt: openedAt as number } : {}) } : null;
  if (!RELAYED.includes(kind as RelayKind) || typeof to !== "string") return null;
  return { kind: kind as RelayKind, to, body };
}

function send(ws: WebSocket, message: Outbound) {
  ws.send(JSON.stringify(message));
}

export const USER_HEADER = "X-MLS-User";
export const SESSION_HEADER = "X-MLS-Session";
/** The session id (`sessionKey`) a socket was opened under, so plain Sign out closes only that session's sockets. */
export const SID_HEADER = "X-MLS-Sid";
export const SIGNED_OUT_CLOSE = 4401;
export const BACKUP_PATH = "/api/backup";

const userTag = (userId: string) => `user:${userId}`;
const attachment = (ws: WebSocket) => ws.deserializeAttachment() as Attachment;

export class Room extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS session_floors (user_id TEXT PRIMARY KEY, version INTEGER NOT NULL)`);
    createMemberTables(ctx.storage.sql);
    createChatTables(ctx.storage.sql);
    createLibraryTables(ctx.storage.sql);
    createGigTables(ctx.storage.sql);
    createNoteTables(ctx.storage.sql);
    createGuestTables(ctx.storage.sql);
    // The runtime answers the heartbeat itself, so a beat never wakes the Room. The roster reads when each socket last beat.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(BEAT, BEAT));
  }

  private floor(userId: string): number {
    return this.ctx.storage.sql.exec<{ version: number }>(`SELECT version FROM session_floors WHERE user_id = ?`, userId).toArray()[0]?.version ?? 0;
  }

  async fetch(request: Request): Promise<Response> {
    const userId = request.headers.get(USER_HEADER);
    const version = Number(request.headers.get(SESSION_HEADER));
    if (!userId || !(version >= this.floor(userId))) return Response.json({ error: "signed-out" }, { status: 401 });
    if (!hasMeta(this.ctx.storage.sql) && !(await this.bareRoomOpens(request, userId))) return Response.json({ error: "no-room" }, { status: 404 });
    if (shutOut(this.ctx.storage.sql, userId, request.headers.get("Upgrade") === "websocket")) return Response.json({ error: "not-a-member" }, { status: 403 });
    if (new URL(request.url).pathname === BACKUP_PATH) return handleBackup(request, this.ctx.storage, this.ctx.id.name, userId, myLibraryPerAccount(this.env.MY_SONGS_PER_ACCOUNT));
    if (request.method === "POST") return importBandFile(request, this.ctx.storage, this.band, userId, this.env.APP_ORIGIN);
    if (request.headers.get("Upgrade") !== "websocket") {
      return Response.json({ room: this.ctx.id.name, peers: this.ctx.getWebSockets().length });
    }
    const peers = this.ctx.getWebSockets().map((ws) => this.ctx.getTags(ws)[0]);
    const you = crypto.randomUUID();
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [you, userTag(userId)]);
    server.serializeAttachment({ version, sid: request.headers.get(SID_HEADER) ?? undefined });
    send(server, { kind: "hello", you, peers, lineups: [...this.lineups(userId).keys()] });
    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * A room with no band or DM meta opens only as the caller's own room (`self:<userId>`, which handleBackup checks again)
   * or as the `sync-<codeId>` room of a sync-check code that is still live. Every other bare room is `no-room`.
   */
  private async bareRoomOpens(request: Request, userId: string): Promise<boolean> {
    const name = this.ctx.id.name ?? "";
    if (new URL(request.url).pathname === BACKUP_PATH || name === selfRoomId(userId)) return true;
    const sync = SYNC_ROOM.exec(name);
    return !!sync && (await this.env.DIRECTORY.getByName("directory").syncRoomLive(sync[1]));
  }

  /** Sign out everywhere: close this user's sockets from older sessions, and refuse any that arrive late. */
  closeUser(userId: string, version: number) {
    this.ctx.storage.sql.exec(
      `INSERT INTO session_floors (user_id, version) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET version = max(version, excluded.version)`,
      userId,
      version,
    );
    let closed = false;
    for (const ws of this.ctx.getWebSockets(userTag(userId))) {
      if (attachment(ws).version < version) {
        ws.close(SIGNED_OUT_CLOSE, "signed-out");
        closed = true;
      }
    }
    if (closed) this.pushEveryRoster();
  }

  /** Plain Sign out: close only the sockets opened under that one session. */
  closeSession(userId: string, sid: string) {
    let closed = false;
    for (const ws of this.ctx.getWebSockets(userTag(userId))) {
      if (attachment(ws).sid === sid) {
        ws.close(SIGNED_OUT_CLOSE, "signed-out");
        closed = true;
      }
    }
    if (closed) this.pushEveryRoster();
  }

  private closeMember(userId: string) {
    for (const ws of this.ctx.getWebSockets(userTag(userId))) ws.close(NOT_A_MEMBER_CLOSE, "not-a-member");
  }

  private get band() {
    return { sql: this.ctx.storage.sql, bandId: this.ctx.id.name! };
  }

  createBand(user: { userId: string; name: string }, name: string, now: number) {
    return bandRoom.create(this.band, user, name, now);
  }

  bandSummary(userId: string) {
    return bandRoom.summary(this.band, userId);
  }

  bandView(userId: string) {
    return bandRoom.view(this.band, userId);
  }

  bandPreview(inviterId: string, userId: string, legacy = false) {
    return bandRoom.preview(this.band, inviterId, userId, legacy);
  }

  joinBand(user: { userId: string; name: string }, code: { inviterId: string; madeAt: number; legacy?: boolean }, now: number) {
    return bandRoom.join(this.band, user, code, now);
  }

  makeAdmin(adminId: string, userId: string) {
    return bandRoom.makeAdmin(this.band, adminId, userId);
  }

  removeAdmin(adminId: string, userId: string) {
    return bandRoom.removeAdmin(this.band, adminId, userId);
  }

  removeMember(adminId: string, userId: string, now: number) {
    const band = bandRoom.remove(this.band, adminId, userId, now);
    gigRoom.dropMember(this.band, userId);
    this.closeMember(userId);
    this.pushEveryRoster();
    return band;
  }

  leaveBand(userId: string, now: number) {
    bandRoom.leave(this.band, userId, now);
    gigRoom.dropMember(this.band, userId);
    this.closeMember(userId);
    this.pushEveryRoster();
  }

  /** Account delete. Leaves even when this player is the sole admin, handing the band to the longest-standing other member. */
  leaveForDelete(userId: string, now: number) {
    bandRoom.leaveDeleting(this.band, userId, now);
    gigRoom.dropMember(this.band, userId);
    this.closeMember(userId);
    this.pushEveryRoster();
  }

  /** Deletes backup rows for a self room (`self:<userId>`). A band room is left alone. */
  clearSelfBackup() {
    if (!this.ctx.id.name?.startsWith("self:")) return;
    const sql = this.ctx.storage.sql;
    if (!sql.exec(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'backup_items'`).toArray().length) return;
    sql.exec(`DELETE FROM backup_items`);
  }

  requireAdmin(userId: string) {
    bandRoom.requireAdmin(this.band, userId);
  }

  requireCreator(userId: string) {
    bandRoom.requireCreator(this.band, userId);
  }

  setScrollWithLeader(adminId: string, on: boolean) {
    return bandRoom.setScrollWithLeader(this.band, adminId, on);
  }

  bandPack(userId: string) {
    return bandRoom.pack(this.band, userId);
  }

  createDm(people: [Person, Person], now: number) {
    chatRoom.createDm(this.band, people, now);
  }

  chatMessages(userId: string, after: number) {
    return chatRoom.messages(this.band, userId, after);
  }

  /** Stores the post, and a post this call stored goes to every phone on the room's socket. */
  chatPost(author: Person, msgId: string, text: string, now: number, card: Card | null = null) {
    return this.broadcast(chatRoom.post(this.band, guestAuthor(this.band.sql, author, now), msgId, text, now, card));
  }

  /** Stops the author's song card and its update chain. Each card this call stopped goes to every phone on the room's socket, so an open thread reads it at once. */
  chatUnsendSong(userId: string, shareId: string) {
    const { message, stopped } = chatRoom.unsendSong(this.band, userId, shareId);
    for (const card of stopped) this.toReaders(card);
    return message;
  }

  chatStopSetlist(authorId: string, ref: string) {
    for (const card of chatRoom.stopSetlist(this.band, authorId, ref)) this.toReaders(card);
  }

  liveSongCards(authorId: string, refs: string[]) {
    return chatRoom.liveSongCards(this.band, authorId, refs);
  }

  sentSongCards(userId: string) {
    return chatRoom.sentSongCards(this.band, userId);
  }

  private broadcast(posted: Posted) {
    if (posted.stored) this.toReaders(posted.message);
    return posted;
  }

  private toReaders(message: ChatMessage) {
    for (const ws of this.ctx.getWebSockets()) if (readsChat(this.ctx.storage.sql, this.userOf(ws))) send(ws, { kind: "message", message });
  }

  planGig(planner: Person, fields: GigFields, now: number) {
    const planned = gigRoom.plan(this.band, planner, fields, now);
    this.broadcast(planned.posted);
    return planned;
  }

  /** A session the start ended for being idle ends on its phones too. */
  gigGoLive(userId: string, fields: LiveFields, now: number) {
    const started = gigRoom.goLive(this.band, userId, fields, now);
    if ("ended" in started) for (const gigId of started.ended) this.endLive(gigId, this.gigSockets(gigId));
    return started;
  }

  gigList(userId: string) {
    return gigRoom.list(this.band, userId);
  }

  gigOpen(userId: string, gigId: string) {
    return gigRoom.open(this.band, userId, gigId);
  }

  gigLineup(userId: string, gigId: string, lineup: string[]) {
    const view = gigRoom.setLineup(this.band, userId, gigId, lineup);
    for (const ws of this.ctx.getWebSockets()) {
      const joined = attachment(ws).gigId === gigId;
      const onLineup = view.gig.lineup.includes(this.userOf(ws));
      if (joined && !onLineup && !this.followsAsGuest(this.userOf(ws), gigId)) ws.close(NOT_ON_LINEUP_CLOSE, "not-on-lineup");
      if (!joined && onLineup) send(ws, { kind: "on-lineup", gigId });
    }
    this.pushRoster(gigId);
    return view;
  }

  /** A member's ask reaches the player leading now and the band's admins at once. */
  gigAsk(userId: string, gigId: string) {
    const view = gigRoom.ask(this.band, userId, gigId);
    this.pushAsks(gigId);
    return view;
  }

  /**
   * Letting one member in tells that member's phones to join, every phone in the gig, the leader's included, the live
   * lineup they are now on, and every phone that saw the ask that it is answered.
   */
  gigAdmit(userId: string, gigId: string, asker: string) {
    const view = gigRoom.admit(this.band, userId, gigId, asker);
    for (const ws of this.ctx.getWebSockets(userTag(asker))) if (attachment(ws).gigId !== gigId) send(ws, { kind: "on-lineup", gigId });
    this.tellGig(gigId, gigRelay.letIn(this.ctx.storage.sql, gigId, asker));
    this.pushAsks(gigId);
    this.pushRoster(gigId);
    return view;
  }

  /** The whole list of asks still waiting, to the sockets of whoever may let a member in and no one else. */
  private pushAsks(gigId: string) {
    const { asks, to } = gigRoom.asks(this.band, gigId);
    for (const ws of this.gigSockets(gigId)) if (to.has(this.userOf(ws))) send(ws, { kind: "lineup-asks", gigId, asks });
  }

  gigBackup(userId: string, gigId: string, backup: string | null) {
    return gigRoom.setBackup(this.band, userId, gigId, backup);
  }

  gigRoute(userId: string, gigId: string, route: RouteChoice) {
    return gigRoom.setRoute(this.band, userId, gigId, route);
  }

  gigSongs(userId: string, gigId: string, songIds: string[]) {
    return gigRoom.setSongs(this.band, userId, gigId, songIds);
  }

  /** Ending is checked first; only then does the live state end too, and every phone in the gig, the leader's included, is told at once. */
  gigEnd(userId: string, gigId: string, now: number) {
    const inIt = this.gigSockets(gigId);
    const view = gigRoom.end(this.band, userId, gigId, now);
    this.endLive(gigId, inIt);
    return view;
  }

  /** `inIt` is the gig's sockets from before it ended, since a walk-in's pass ends with it: they hear the end like everyone, then are let go. */
  private endLive(gigId: string, inIt: WebSocket[]) {
    const copy = gigRelay.end(this.ctx.storage.sql, gigId);
    if (copy) for (const ws of inIt) send(ws, copy);
    this.letEndedGuestsGo(gigId);
  }

  /** `gigSockets` closes the socket of a guest whose pass is over. */
  private letEndedGuestsGo(gigId: string) {
    this.gigSockets(gigId);
  }

  /** A state the Room itself wrote, to every phone in the gig, or nothing when it wrote none. */
  private tellGig(gigId: string, copy: GigCopy | null) {
    if (copy) for (const ws of this.gigSockets(gigId)) send(ws, copy);
  }

  /** A pack download writes the player's receipt, which can turn them synced on the roster. */
  async gigPack(userId: string, gigId: string, now: number) {
    const pack = await gigRoom.pack(this.band, this.env.SESSION_SECRET, userId, gigId, now);
    this.pushRoster(gigId);
    return pack;
  }

  gigViaLink(userId: string, gigId: string) {
    return gigRoom.viaLink(this.band, userId, gigId);
  }

  requireGigAdmin(userId: string, gigId: string) {
    gigRoom.requireGigAdmin(this.band, userId, gigId);
  }

  guestCreate(adminId: string, fields: PassFields, codeId: string, now: number) {
    return guestRoom.create(this.band, adminId, fields, codeId, now);
  }

  guestList(adminId: string, gigId: string) {
    return guestRoom.list(this.band, adminId, gigId);
  }

  /** Revoke closes the guest's link to the gig at once, and tells the lineup's phones to ask again for the new secret. */
  guestRevoke(adminId: string, passId: string) {
    const revoked = guestRoom.revoke(this.band, adminId, passId);
    const { gigId } = revoked.pass;
    const { guest } = revoked;
    const out = guest !== null && shutOut(this.ctx.storage.sql, guest, true);
    for (const ws of this.ctx.getWebSockets()) {
      const joined = attachment(ws).gigId === gigId;
      if (guest !== null && this.userOf(ws) === guest && (out || joined)) ws.close(NOT_ON_LINEUP_CLOSE, "pass-revoked");
      else if (joined) send(ws, { kind: "on-lineup", gigId });
    }
    return revoked;
  }

  /** `userId` is null for a phone with no identity yet. */
  setlistLook(maker: string, setlistId: string, userId: string | null) {
    return walkInRoom.look(this.band, maker, setlistId, userId);
  }

  setlistJoin(scan: Scan, now: number) {
    return this.ctx.storage.transactionSync(() => walkInRoom.join(this.band, scan, guestDayMs(this.env.GUEST_DAY_MS), now));
  }

  walkIns(userId: string, gigId: string) {
    return walkInRoom.list(this.band, userId, gigId, new Set(this.openIn(gigId).map(this.userOf)), Date.now());
  }

  /** Lets the removed walk-in's phones go at once, and answers with who is left. */
  walkInRemove(userId: string, gigId: string, passId: string) {
    const removed = walkInRoom.remove(this.band, userId, gigId, passId);
    for (const ws of this.ctx.getWebSockets(userTag(removed)))
      if (attachment(ws).gigId === gigId && shutOut(this.ctx.storage.sql, removed) && !this.followsAsGuest(removed, gigId)) ws.close(NOT_ON_LINEUP_CLOSE, "pass-revoked");
    return this.walkIns(userId, gigId);
  }

  requireCodeReset(userId: string, setlistId: string) {
    walkInRoom.requireReset(this.band, userId, setlistId);
  }

  /** `userId` is null for a phone with no account and no guest cookie yet. */
  guestOpen(userId: string | null, passId: string, now: number) {
    return guestRoom.open(this.band, userId, passId, now);
  }

  /** `keyHash` is the SHA-256 of a phone's claim key, or null for an account or a guest phone claiming with its cookie. The pass's 7 days start now. */
  guestClaim(userId: string, passId: string, now: number, keyHash: string | null) {
    return this.ctx.storage.transactionSync(() => guestRoom.claim(this.band, userId, passId, now, keyHash, guestDayMs(this.env.GUEST_DAY_MS)));
  }

  /** Hands the guest's live passes here to the account they just made, in one write. */
  guestKeep(guestId: string, accountId: string, now: number) {
    return this.ctx.storage.transactionSync(() => guestRoom.keep(this.band, guestId, accountId, now));
  }

  songNotes(userId: string, songId: string) {
    return noteRoom.list(this.band, userId, songId);
  }

  addSongNote(author: Person, fields: NoteFields, now: number) {
    const added = noteRoom.add(this.band, author, fields, now);
    this.broadcast(added.posted);
    return added;
  }

  deleteSongNote(userId: string, noteId: string, now: number) {
    return noteRoom.remove(this.band, userId, noteId, now);
  }

  bandLibrary(userId: string) {
    return bandLibrary.view(this.band, userId);
  }

  exportBand(userId: string, now: number) {
    return exportBand(this.band, userId, this.env.APP_ORIGIN, now);
  }

  requireMember(userId: string) {
    bandLibrary.requireMember(this.band, userId);
  }

  shareSong(userId: string, share: SongShare, from: StoredShare[] | null, now: number, matchPrint = false) {
    return bandLibrary.shareSong(this.band, userId, share, from, now, matchPrint);
  }

  shareSetlist(userId: string, fields: SetlistShare, now: number) {
    return bandLibrary.shareSetlist(this.band, userId, fields, now);
  }

  editBandSong(userId: string, songId: string, base: number, change: SongChange | null, now: number) {
    return bandLibrary.editSong(this.band, userId, songId, base, change, now);
  }

  editBandSetlist(userId: string, setlistId: string, base: number, fields: SetlistFields, now: number) {
    return bandLibrary.editSetlist(this.band, userId, setlistId, base, fields, now);
  }

  unshareBandSong(userId: string, songId: string, now: number) {
    bandLibrary.unshareSong(this.band, userId, songId, now);
  }

  unshareBandSetlist(userId: string, setlistId: string, now: number) {
    bandLibrary.unshareSetlist(this.band, userId, setlistId, now);
  }

  bandSetlistHolding(userId: string, setlistId: string) {
    return bandLibrary.setlistHolding(this.band, userId, setlistId);
  }

  openSetlistByCode(userId: string, setlistId: string) {
    bandLibrary.openByCode(this.band, userId, setlistId);
  }

  heldByPrint(userId: string, print: string, except: string | null, takenFrom: string[] | null) {
    return bandLibrary.heldByPrint(this.band, userId, print, except, takenFrom);
  }

  receiveCopy(from: StoredShare[], print: string) {
    selfCopies.receive(this.ctx.storage.sql, from, print);
  }

  copyChains(copyId: string | null, print: string) {
    return selfCopies.chains(this.ctx.storage.sql, copyId, print);
  }

  sendSetlist(ownerId: string, send: SetlistSend, now: number) {
    return selfCopies.sendSetlist(this.ctx.storage.sql, ownerId, send, now);
  }

  setlistSend(shareId: string): SentSetlist | null {
    return selfCopies.setlistSend(this.ctx.storage.sql, shareId);
  }

  receiveSetlist(setlist: StoredShare[], songs: { chain: StoredShare[]; print: string }[]) {
    selfCopies.receiveSetlist(this.ctx.storage.sql, setlist, songs);
  }

  heldChain(copyId: string) {
    return selfCopies.held(this.ctx.storage.sql, copyId);
  }

  bandSharedBy(userId: string) {
    return bandLibrary.sharedBy(this.band, userId);
  }

  copySources(ids: string[]) {
    return selfCopies.sourcesOf(this.ctx.storage.sql, ids);
  }

  liveSetlistSends(shareIds: string[]) {
    return selfCopies.liveSends(this.ctx.storage.sql, shareIds);
  }

  setlistSends() {
    return selfCopies.sends(this.ctx.storage.sql);
  }

  stopSetlistSend(userId: string, shareId: string) {
    selfCopies.stopSend(this.ctx.storage.sql, userId, shareId);
  }

  private socketId = (ws: WebSocket) => this.ctx.getTags(ws)[0];
  private userOf = (ws: WebSocket) => this.ctx.getTags(ws)[1].slice("user:".length);
  private gigSockets = (gigId: string, except: WebSocket | null = null) => this.ctx.getWebSockets().filter((ws) => ws !== except && attachment(ws).gigId === gigId && this.stillIn(ws, gigId));

  private openIn = (gigId: string, gone: WebSocket | null = null) => this.gigSockets(gigId, gone).filter((ws) => ws.readyState === WebSocket.READY_STATE_OPEN);

  /** Whether `userId` is outside the band and holds a live pass for the gig. */
  private followsAsGuest = (userId: string, gigId: string) => shutOut(this.ctx.storage.sql, userId) && liveGuestGigs(this.ctx.storage.sql, userId).has(gigId);

  /** A guest's socket stays in the gig only while the pass lasts. One that ended is closed here, as revoke closes it, so no later move reaches it. */
  private stillIn(ws: WebSocket, gigId: string) {
    const userId = this.userOf(ws);
    if (!shutOut(this.ctx.storage.sql, userId) || this.followsAsGuest(userId, gigId)) return true;
    ws.close(NOT_ON_LINEUP_CLOSE, "pass-ended");
    return false;
  }

  /** A band or DM room gates its relay on tonight's lineup. A bare room with no members relays between any two sockets. */
  private get gated() {
    return this.ctx.storage.sql.exec(`SELECT 1 FROM meta`).toArray().length > 0;
  }

  /**
   * The gigs `userId` is on the lineup of, each with its leader. Membership alone is not enough (PLAN.md 7.14), and an
   * admin who isn't playing is not let in. `hello` and `join-gig` both read this, so the greeting never disagrees with the join.
   */
  private lineups(userId: string): Map<string, string> {
    try {
      return gigRoom.lineups(this.band, userId);
    } catch (error) {
      if (error instanceof Refused) return new Map();
      throw error;
    }
  }

  /**
   * Lineup players are told where the leader's socket is, and when the leader arrives the waiting players are told too.
   * Of the leader's phones, the one that opened the gig first leads until it leaves, so opening the gig on a second phone
   * moves nobody. A reconnecting phone sends back the `openedAt` it was given (only ever earlier than now), so a room
   * blip keeps its place.
   */
  private joinGig(ws: WebSocket, { gigId, openedAt, build, roomClock }: JoinGig & OnPhone) {
    const leader = this.lineups(this.userOf(ws)).get(gigId);
    if (!leader) return ws.close(NOT_ON_LINEUP_CLOSE, "not-on-lineup");
    const now = Date.now();
    ws.serializeAttachment({ ...this.inGig(ws, gigId), gigId, openedAt: Math.min(openedAt ?? now, now), joinedAt: now, build, roomClock });
    this.closeExtra(ws, gigId);
    const sockets = this.gigSockets(gigId);
    const opened = (socket: WebSocket) => attachment(socket).openedAt ?? now;
    const leaderSocket = sockets.filter((other) => this.userOf(other) === leader).sort((a, b) => opened(a) - opened(b))[0];
    const tell = (to: WebSocket) =>
      send(to, { kind: "gig", gigId, you: this.socketId(to), leader: leaderSocket ? this.socketId(leaderSocket) : null, openedAt: opened(to) });
    if (leaderSocket === ws) for (const other of sockets) if (other !== ws) tell(other);
    tell(ws);
    this.pushRoster(gigId, { joined: true });
    this.askedBefore(ws, gigId);
    this.askOldClocks(gigId, [ws]);
  }

  /** A lineup player asks for the room's copy. That also joins the gig's socket list, so every later copy reaches it. */
  private askGig(ws: WebSocket, { gigId, build, roomClock }: { gigId: string } & OnPhone) {
    if (!this.lineups(this.userOf(ws)).get(gigId)) return ws.close(NOT_ON_LINEUP_CLOSE, "not-on-lineup");
    const attaching = attachment(ws).gigId !== gigId;
    if (attaching) ws.serializeAttachment({ ...this.inGig(ws, gigId), gigId, openedAt: Date.now(), build, roomClock });
    if (attaching) this.closeExtra(ws, gigId);
    send(ws, gigRelay.copy(this.ctx.storage.sql, gigId));
    if (!attaching) return;
    this.pushRoster(gigId);
    this.askedBefore(ws, gigId);
    this.askOldClocks(gigId, [ws]);
  }

  /** A walk-in who opens the gig once too often loses the socket that has been in it longest. */
  private closeExtra(ws: WebSocket, gigId: string) {
    const since = (socket: WebSocket) => (socket === ws ? Infinity : (attachment(socket).joinedAt ?? attachment(socket).openedAt ?? 0));
    const own = this.openIn(gigId).filter((other) => this.userOf(other) === this.userOf(ws)).sort((a, b) => since(a) - since(b));
    for (const extra of walkInRoom.tooMany(this.ctx.storage.sql, this.userOf(ws), own)) extra.close(NOT_ON_LINEUP_CLOSE, "opened-elsewhere");
  }

  /** A socket's attachment as it moves into `gigId`: what it was asked or told about another gig does not come along. `walkIn` saves a clock ping a table read. */
  private inGig(ws: WebSocket, gigId: string): Attachment {
    const now = attachment(ws);
    const walkIn = walkInRoom.walksIn(this.ctx.storage.sql, this.userOf(ws), Date.now());
    return now.gigId === gigId ? { ...now, walkIn } : { ...now, walkIn, asked: undefined, told: undefined };
  }

  /**
   * The leader's Update now. Only a socket in the gig whose player leads it now, by the gig's own record, may send it,
   * and only once the gig is live and that socket reported its version. The ask is kept on the leader's socket and passed
   * to every lineup socket that reported a different version. A socket that reported none runs code from before this
   * ask existed and cannot show it, so it is sent nothing.
   */
  private askUpdate(ws: WebSocket, gigId: string) {
    const userId = this.userOf(ws);
    const own = attachment(ws);
    const leading = own.gigId === gigId && !shutOut(this.ctx.storage.sql, userId) && this.lineups(userId).get(gigId) === userId;
    const source = leading ? gigRoom.roster(this.band, gigId) : null;
    if (!source || typeof own.build !== "string") return send(ws, { kind: "update-refused", gigId, refused: "not-leading" });
    ws.serializeAttachment({ ...own, asked: true });
    for (const other of this.gigSockets(gigId)) if (other !== ws) this.tellUpdate(other, gigId, own.build, source.lineup);
  }

  /** Sends one socket the ask when its player is on the lineup and its phone reported a version other than `leaderBuild`. */
  private tellUpdate(ws: WebSocket, gigId: string, leaderBuild: string, lineup: readonly string[]) {
    const { build } = attachment(ws);
    if (typeof build !== "string" || build === leaderBuild || !lineup.includes(this.userOf(ws))) return;
    this.sendUpdate(ws, gigId);
  }

  /** A phone that joins after the player leading now asked, on another version, is asked as it joins, once per socket. */
  private askedBefore(ws: WebSocket, gigId: string) {
    if (attachment(ws).told) return;
    const leader = this.lineups(this.userOf(ws)).get(gigId);
    const asker = this.gigSockets(gigId).find((other) => other !== ws && attachment(other).asked && this.userOf(other) === leader);
    const leaderBuild = asker ? attachment(asker).build : null;
    const source = typeof leaderBuild === "string" ? gigRoom.roster(this.band, gigId) : null;
    if (source && typeof leaderBuild === "string") this.tellUpdate(ws, gigId, leaderBuild, source.lineup);
  }

  /**
   * In a gig on the Room's clock, a lineup phone on a version that runs the band on another clock is asked to update,
   * once per socket, with no tap from the leader. The leader's own phone is asked too. A version reads the Room's clock
   * if any phone on it in the gig says so.
   */
  private askOldClocks(gigId: string, sockets: WebSocket[]) {
    const readers = new Set(this.gigSockets(gigId).map(attachment).filter((phone) => phone.roomClock).map((phone) => phone.build));
    const behind = sockets.filter((ws) => {
      const { build, roomClock, told } = attachment(ws);
      return !told && !roomClock && typeof build === "string" && !readers.has(build);
    });
    if (!behind.length || gigRelay.copy(this.ctx.storage.sql, gigId).state?.clock !== "room") return;
    const lineup = gigRoom.roster(this.band, gigId)?.lineup ?? [];
    for (const ws of behind) if (lineup.includes(this.userOf(ws))) this.sendUpdate(ws, gigId);
  }

  private sendUpdate(ws: WebSocket, gigId: string) {
    ws.serializeAttachment({ ...attachment(ws), told: true });
    send(ws, { kind: "update-now", gigId });
  }

  /**
   * The roster of a live gig, built by the one rule in gig-check-in-model from the gig's open sockets and the pack
   * receipts, and sent to the gig sockets of the players `gigRoom.roster` names, and to no one else. A
   * socket is sent a roster only when it differs from the last one sent there, except to a socket that asked. `gone` is a
   * socket that is closing but still listed. Returns when the Room should look again, and sets the alarm for it unless
   * the alarm itself is asking. The alarm sends only for beats: in a gig where no socket has beaten, every change it
   * could see (a join, a close, a receipt) has already sent its own roster. The leader's presence is looked at with it,
   * and `joined` sends that to everyone even when it has not changed.
   */
  private pushRoster(
    gigId: string,
    { gone = null, asker = null, timer = false, joined = false }: { gone?: WebSocket | null; asker?: WebSocket | null; timer?: boolean; joined?: boolean } = {},
  ): number | null {
    const source = gigRoom.roster(this.band, gigId);
    if (!source) return null;
    const open = this.openIn(gigId, gone);
    const now = Date.now();
    const sockets = open.map((ws) => ({
      userId: this.userOf(ws),
      lastBeat: this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? null,
      joinedAt: attachment(ws).joinedAt ?? null,
      build: attachment(ws).build ?? null,
    }));
    const roster: Roster = { kind: "roster", gigId, packRev: source.packRev, rows: rosterRows(source.lineup, sockets, source.receipts, now) };
    const key = rosterKey(roster);
    const to = open.filter((ws) => source.to.has(this.userOf(ws)));
    const looks = [to.length > 0 ? nextLookAt(sockets, now) : null, this.pushPresence(gigId, open, now, joined)].filter((at) => at !== null);
    const next = looks.length > 0 ? Math.min(...looks) : null;
    if (!timer && next !== null) void this.armLook(next);
    if (timer && !anyBeat(sockets)) return next;
    for (const ws of to) {
      if (ws !== asker && attachment(ws).rosterKey === key) continue;
      ws.serializeAttachment({ ...attachment(ws), rosterKey: key });
      send(ws, roster);
    }
    return next;
  }

  /**
   * Tells every phone in a live gig, a guest's included, whether the phone of the player leading now still answers. A
   * socket hears it when it changed since the last one sent there, or always for `everyone`. A phone that has not beaten
   * since it joined is measured from its join. Returns when the presence next changes if the leader stays silent; the
   * roster's own looks notice beats that resume.
   */
  private pushPresence(gigId: string, open: readonly WebSocket[], now: number, everyone: boolean): number | null {
    const leader = gigRelay.copy(this.ctx.storage.sql, gigId).state?.leader;
    if (!leader) return null;
    const heard = open
      .filter((ws) => this.userOf(ws) === leader)
      .map((ws) => Math.max(this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0, attachment(ws).joinedAt ?? 0, attachment(ws).openedAt ?? 0));
    const { state, quietMs, changesAt } = leaderStand(heard, now);
    const presenceKey = `${gigId} ${leader} ${state}`;
    for (const ws of open) {
      if (!everyone && attachment(ws).presenceKey === presenceKey) continue;
      ws.serializeAttachment({ ...attachment(ws), presenceKey });
      send(ws, { kind: "leader-presence", gigId, leader, state, quietMs });
    }
    return changesAt;
  }

  /** Every live gig with a socket in it, after a change that can touch any of them: a member removed, a sign-out. */
  private pushEveryRoster() {
    for (const gigId of this.gigsWithSockets()) this.pushRoster(gigId);
  }

  private gigsWithSockets() {
    return new Set(this.ctx.getWebSockets().flatMap((ws) => attachment(ws).gigId ?? []));
  }

  private async armLook(at: number) {
    const set = await this.ctx.storage.getAlarm();
    if (set === null || set > at || set < Date.now()) await this.ctx.storage.setAlarm(at);
  }

  /** The timer that notices a socket gone quiet, or beating again. It runs only while a live gig has a socket that beats and someone to tell. */
  async alarm() {
    const looks = [...this.gigsWithSockets()].map((gigId) => this.pushRoster(gigId, { timer: true })).filter((at): at is number => at !== null);
    if (looks.length > 0) await this.ctx.storage.setAlarm(Math.min(...looks));
  }

  /** A phone that closes its socket, or whose socket fails, reads Not connected at once. The closing socket may still be listed, so it is left out by hand. */
  async webSocketClose(ws: WebSocket, code: number, reason: string) {
    try {
      ws.close(code, reason);
    } catch {
      // 1005 and 1006 are never sent on the wire, so a close without a code is answered with a plain one.
      try {
        ws.close(1000, "closed");
      } catch {
        // Already closed.
      }
    }
    this.closed(ws);
  }

  async webSocketError(ws: WebSocket) {
    this.closed(ws);
  }

  private closed(ws: WebSocket) {
    const gigId = attachment(ws)?.gigId;
    if (gigId) this.pushRoster(gigId, { gone: ws });
  }

  /**
   * The leader's new state: kept and forwarded to the rest of the gig's sockets only when this send stored it. The
   * sender hears it back only when the Room kept it with a player it had let in meanwhile.
   */
  private takeGig(ws: WebSocket, sent: GigSend) {
    if (shutOut(this.ctx.storage.sql, this.userOf(ws))) return send(ws, { kind: "gig-refused", opId: sent.kind === "gig-op" ? sent.op.opId : null, refused: "not-allowed" });
    const inIt = this.gigSockets(sent.state.gigId);
    const taken = gigRelay.take(this.ctx.storage.sql, attachment(ws).gigId ?? null, this.userOf(ws), sent, Date.now());
    if (!taken.stored) return send(ws, { kind: "gig-refused", opId: sent.kind === "gig-op" ? sent.op.opId : null, refused: taken.refused });
    for (const other of inIt) if (other !== ws || taken.copy.state !== sent.state) send(other, taken.copy);
    // A start makes the gig live and a hand-off moves who receives the roster.
    this.pushRoster(taken.copy.state.gigId);
    if (taken.copy.state.status === "ended") this.letEndedGuestsGo(taken.copy.state.gigId);
    if (sent.kind === "gig-start") this.askOldClocks(sent.state.gigId, this.gigSockets(sent.state.gigId));
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    const rx = Date.now();
    if (message === BEAT) return;
    const value = parseJson(message);
    // A clock ping is answered before anything else: no storage, no Directory call and no usage count, so nothing delays its stamp.
    if (isTime(message, value)) {
      if (tooLongForWalkIn(message) && attachment(ws).walkIn) return;
      const ping = asTimePing(message, value);
      // Date.now() is whole ms, so the middle of that ms is the closest guess.
      return send(ws, ping ? { kind: "time", ...ping, at: rx + 0.5 } : { kind: "error", error: "bad-message" });
    }
    if (walkInRoom.drops(this.ctx.storage.sql, this.userOf(ws), message, value?.kind)) return;
    const bytes = typeof message === "string" ? new TextEncoder().encode(message).byteLength : message.byteLength;
    try {
      this.takeMessage(ws, parseInbound(message, value), rx);
    } finally {
      try {
        await this.env.DIRECTORY.getByName("directory").recordUsage(1, bytes);
      } catch {
        // The message was already handled. A counter miss must not change that.
      }
    }
  }

  private takeMessage(ws: WebSocket, inbound: Inbound | null, rx: number) {
    if (!inbound) return send(ws, { kind: "error", error: "bad-message" });
    if (inbound.kind === "join-gig") return this.joinGig(ws, inbound);
    if (inbound.kind === "gig-state") return this.askGig(ws, inbound);
    if (inbound.kind === "update-now") return this.askUpdate(ws, inbound.gigId);
    if (inbound.kind === "gig-op" || inbound.kind === "gig-start") return this.takeGig(ws, inbound);
    // Answered only on a socket in that gig whose player the Room sends the roster to; anyone else hears nothing.
    if (inbound.kind === "roster-ask") {
      if (attachment(ws).gigId !== inbound.gigId) return;
      this.pushRoster(inbound.gigId, { asker: ws });
      if (gigRoom.asks(this.band, inbound.gigId).asks.length > 0) this.pushAsks(inbound.gigId);
      return;
    }
    const target = this.ctx.getWebSockets(inbound.to).find((ws) => this.socketId(ws) === inbound.to);
    if (!target) return send(ws, { kind: "error", error: "no-peer", to: inbound.to });
    const gigId = attachment(ws).gigId;
    if (this.gated && (!gigId || attachment(target).gigId !== gigId)) return send(ws, { kind: "error", error: "not-on-lineup", to: inbound.to });
    send(target, { kind: inbound.kind, from: this.socketId(ws), body: inbound.body, rx, tx: Date.now() });
  }
}
