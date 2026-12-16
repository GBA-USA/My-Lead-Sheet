import { LANDING_PATH } from "./codes";
import type { Directory } from "./directory";
import { readJsonObject, Refused } from "./refused";
import { BACKUP_PATH, SESSION_HEADER, USER_HEADER, type Room } from "./room";
import { selfRoomId } from "./room-backup";
import { readGuest } from "./guest-session";
import { readSession } from "./session";
import { BUSY_RETRY_SECONDS } from "./usage-limits";

export { Directory } from "./directory";
export { Room } from "./room";

export interface Env {
  DIRECTORY: DurableObjectNamespace<Directory>;
  ROOM: DurableObjectNamespace<Room>;
  APP_ORIGIN?: string;
  RP_ID?: string;
  RP_NAME?: string;
  SESSION_SECRET?: string;
  CHALLENGE_TTL_SECONDS?: string;
  GOOGLE_ISSUER?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
  PASSWORD_PEPPER?: string;
  PASSWORD_MINUTE_MS?: string;
  CODE_MINUTE_MS?: string;
  PREVIEW_OPEN_ACCESS?: string;
  MY_SONGS_PER_ACCOUNT?: string;
  /** "1" pauses new room sockets and backup syncs. Empty leaves the relay open. */
  RELAY_PAUSED?: string;
  /** Replaces one account's backup syncs per minute. Unset keeps the default cap. */
  ACCOUNT_BACKUPS_PER_MINUTE?: string;
  /** Bearer token for GET and POST /api/admin/usage. Unset hides the route. */
  ADMIN_TOKEN?: string;
}

const ROOM_PATH = /^\/api\/rooms\/([A-Za-z0-9_-]{1,64})$/;
const DIRECTORY_PATH = /^\/api\/(auth|me|codes|friends|bands|guest|chat|shares|preview-enter)(\/|$)/;

const refuse = (error: string, status: number) => Response.json({ error }, { status });

const busy = (status: 429 | 503, retryAfter: number) =>
  Response.json({ error: "busy" }, { status, headers: { "Retry-After": String(retryAfter), "Cache-Control": "no-store" } });

/** A browser always sends Origin on a POST and a socket upgrade, so anything else is another site or not a browser. */
const fromApp = (request: Request, env: Env) => !!env.APP_ORIGIN && request.headers.get("Origin") === env.APP_ORIGIN;

function tokenMatches(request: Request, token: string | undefined): boolean {
  if (!token) return false;
  const header = request.headers.get("Authorization");
  if (!header?.startsWith("Bearer ")) return false;
  const given = new TextEncoder().encode(header.slice("Bearer ".length));
  const want = new TextEncoder().encode(token);
  if (given.byteLength !== want.byteLength) return false;
  return crypto.subtle.timingSafeEqual(given, want);
}

async function adminUsage(request: Request, env: Env): Promise<Response> {
  if (!tokenMatches(request, env.ADMIN_TOKEN)) return refuse("not-found", 404);
  const directory = env.DIRECTORY.getByName("directory");
  if (request.method === "GET") return Response.json(await directory.usage());
  if (request.method !== "POST") return refuse("not-found", 404);
  try {
    const body = await readJsonObject(request, 1024);
    if (typeof body.paused !== "boolean") return refuse("bad-request", 400);
    await directory.setPaused(body.paused);
    return Response.json(await directory.usage());
  } catch (error) {
    if (error instanceof Refused) return refuse(error.reason, error.status);
    throw error;
  }
}

/**
 * Who opens a room: the account whose session the Directory still honours, else, for a band room path only (never the
 * backup), a guest whose cookie and `guests` row agree and who holds a pass in that band. A current session always wins.
 */
async function roomCaller(request: Request, env: Env, roomOf: (userId: string) => string, traffic: "room" | "backup") {
  const now = Date.now();
  const directory = env.DIRECTORY.getByName("directory");
  const session = await readSession(env.SESSION_SECRET, request.headers.get("Cookie"), now);
  if (session) {
    const roomId = roomOf(session.userId);
    if (await directory.authorizeRoom(session.userId, session.version, roomId)) return { id: session.userId, version: session.version, roomId };
  }
  if (traffic !== "room") return null;
  const guest = await readGuest(env.SESSION_SECRET, request.headers.get("Cookie"), now);
  if (!guest) return null;
  const roomId = roomOf(guest.guestId);
  return (await directory.authorizeGuestRoom(guest.guestId, guest.version, roomId, session)) ? { id: guest.guestId, version: guest.version, roomId } : null;
}

async function enterRoom(request: Request, env: Env, roomOf: (userId: string) => string, traffic: "room" | "backup"): Promise<Response> {
  const upgrade = request.headers.get("Upgrade") === "websocket";
  const writes = upgrade || request.method !== "GET";
  if (writes && !fromApp(request, env)) return refuse("wrong-origin", 403);
  const caller = await roomCaller(request, env, roomOf, traffic);
  if (!caller) return refuse("signed-out", 401);
  const { id, version, roomId } = caller;
  const directory = env.DIRECTORY.getByName("directory");
  if (traffic === "backup" && request.method === "POST") {
    const bytes = Number(request.headers.get("Content-Length") ?? 0);
    const gate = await directory.gate(id, "backup", Number.isFinite(bytes) ? bytes : 0);
    if (gate.status !== "ok") return busy(gate.status === "paused" ? 503 : 429, gate.status === "busy" ? gate.retryAfter : BUSY_RETRY_SECONDS);
  } else if (traffic === "room" && upgrade) {
    const gate = await directory.gate(id, "connect", 0);
    if (gate.status !== "ok") return busy(gate.status === "paused" ? 503 : 429, gate.status === "busy" ? gate.retryAfter : BUSY_RETRY_SECONDS);
  } else if (traffic === "room" && request.method === "GET") {
    const gate = await directory.probe(id);
    if (gate.status !== "ok") return busy(gate.status === "paused" ? 503 : 429, gate.status === "busy" ? gate.retryAfter : BUSY_RETRY_SECONDS);
  }
  const forwarded = new Request(request);
  forwarded.headers.set(USER_HEADER, id);
  forwarded.headers.set(SESSION_HEADER, String(version));
  return env.ROOM.getByName(roomId).fetch(forwarded);
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/health") return Response.json({ ok: true });
    if (pathname === "/api/admin/usage") return adminUsage(request, env);
    try {
      const room = ROOM_PATH.exec(pathname)?.[1];
      if (room) return await enterRoom(request, env, () => room, "room");
      if (pathname === BACKUP_PATH) return await enterRoom(request, env, selfRoomId, "backup");
    } catch (error) {
      if (error instanceof Refused) return refuse(error.reason, error.status);
      throw error;
    }
    if (LANDING_PATH.test(pathname) && request.method === "GET") return env.DIRECTORY.getByName("directory").fetch(request);
    if (DIRECTORY_PATH.test(pathname)) {
      if (request.method !== "GET" && !fromApp(request, env)) return refuse("wrong-origin", 403);
      return env.DIRECTORY.getByName("directory").fetch(request);
    }
    return refuse("not-found", 404);
  },
} satisfies ExportedHandler<Env>;
