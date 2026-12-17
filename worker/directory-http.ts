import { readGuest, type GuestSession } from "./guest-session";
import type { Env } from "./index";
import { readJsonObject, Refused } from "./refused";
import { CLEARED_COOKIE, needsRenewal, newSid, readSession, renewed, sessionCookie, sessionKey, signSession, type Session } from "./session";

const MAX_BODY_BYTES = 16 * 1024;

export const SONG_SHAPE_HEADER = "X-Song-Shape";
export const CHORDPRO_SHAPE = "chordpro";

/** Whether the caller asked for ChordPro song replies (`X-Song-Shape: chordpro`). Any other value or none means the old shape. */
export const wantsChordPro = (request: Request) => request.headers.get(SONG_SHAPE_HEADER) === CHORDPRO_SHAPE;

export type User = { user_id: string; handle: string; display_name: string; session_version: number };

export const userById = (sql: SqlStorage, userId: string) => sql.exec<User>(`SELECT * FROM users WHERE user_id = ?`, userId).toArray()[0];

/** A user as a Room stores them: the id and the name bandmates see. */
export type Person = { userId: string; name: string };
export const who = (user: User): Person => ({ userId: user.user_id, name: user.display_name });

export interface Context {
  storage: DurableObjectStorage;
  sql: SqlStorage;
  env: Env;
  now: number;
  request: Request;
  body: Record<string, unknown>;
  session: Session | null;
  /** The `mls_guest` cookie, verified but not yet matched to its `guests` row. Only `caller` reads it. */
  guest: GuestSession | null;
}

/** A JSON `body`, or for a browser coming back from Google, `googleReturn`: the word the app shows once it is sent back there. */
export type Reply = ({ body: unknown; googleReturn?: undefined } | { googleReturn: string; body?: undefined }) & { signIn?: User; signOut?: true; cookies?: string[] };

/** True once plain Sign out ended this one session (`revoked_sessions`), so a copy of its cookie is signed out too. */
export const revokedSession = (sql: SqlStorage, session: Session) =>
  sql.exec(`SELECT 1 FROM revoked_sessions WHERE user_id = ? AND sid = ?`, session.userId, sessionKey(session)).toArray().length > 0;

/** The caller's users row as it is now, or null once another request has moved its `session_version` on or this session was signed out. */
export function currentUser(sql: SqlStorage, session: Session | null): User | null {
  const user = session ? userById(sql, session.userId) : undefined;
  return user && session && user.session_version === session.version && !revokedSession(sql, session) ? user : null;
}

/**
 * The signed-in caller, read fresh on every call. Other requests run while this one awaits,
 * so a route calls this again in the same synchronous segment as its write.
 */
export function signedIn(c: Context): User {
  const user = currentUser(c.sql, c.session);
  if (!user) throw new Refused("signed-out", 401);
  return user;
}

/** Who is asking on a route a guest may reach: an account, or a guest phone holding a pass (docs/PLAN-signin-guest.md 3.2). */
export type Caller = { id: string; name: string; kind: "account" | "guest" };

/** The guest's `guests` row as it is now, or null when the cookie names no guest or an older `version`. */
export function currentGuest(sql: SqlStorage, guest: GuestSession | null): { guest_id: string; version: number } | null {
  const row = guest ? sql.exec<{ guest_id: string; version: number }>(`SELECT guest_id, version FROM guests WHERE guest_id = ?`, guest.guestId).toArray()[0] : undefined;
  return row && row.version === guest?.version ? row : null;
}

/**
 * The caller on one of the few routes a guest may reach. A current session always wins over a guest cookie on the same
 * phone. A guest's name is left to the Room, which reads it from the pass. Every other route stays on `signedIn`, which
 * never reads the guest cookie.
 */
export function caller(c: Context): Caller {
  const who = callerOrNobody(c);
  if (!who) throw new Refused("signed-out", 401);
  return who;
}

/** `caller`, or null for a phone with neither a current session nor a current guest cookie. Only the guest pass routes take nobody. */
export function callerOrNobody(c: Context): Caller | null {
  const user = currentUser(c.sql, c.session);
  if (user) return { id: user.user_id, name: user.display_name, kind: "account" };
  const guest = currentGuest(c.sql, c.guest);
  return guest ? { id: guest.guest_id, name: "", kind: "guest" } : null;
}

/** `maxBody` is for the one route whose body carries whole charts. Every other body is capped at 16 KB. */
export type Route = ((c: Context) => Promise<Reply>) & { maxBody?: number };

/** The cookie a reply sets: a new session (new `sid`) on sign-in, a cleared one on sign-out, or a renewed one (same `sid`) for a session older than a day. */
async function replyCookie(env: Env, sql: SqlStorage, reply: Reply, session: Session | null, now: number): Promise<string | null> {
  if (reply.signOut) return CLEARED_COOKIE;
  if (reply.signIn) {
    const fresh = { userId: reply.signIn.user_id, version: reply.signIn.session_version, issuedAt: now, sid: newSid(), signedInAt: now };
    return sessionCookie(await signSession(env.SESSION_SECRET, fresh));
  }
  if (session && needsRenewal(session, now) && currentUser(sql, session)) return sessionCookie(await signSession(env.SESSION_SECRET, renewed(session, now)));
  return null;
}

/** Serves the Directory's API routes. Unknown paths are 404, refusals are `{error}` with their status. */
export async function handleDirectoryRequest(request: Request, storage: DurableObjectStorage, env: Env, routes: Record<string, Route>): Promise<Response> {
  const route = routes[`${request.method} ${new URL(request.url).pathname}`];
  if (!route) return Response.json({ error: "not-found" }, { status: 404 });
  const headers = new Headers({ "Cache-Control": "no-store" });
  try {
    const now = Date.now();
    const session = await readSession(env.SESSION_SECRET, request.headers.get("Cookie"), now);
    const guest = await readGuest(env.SESSION_SECRET, request.headers.get("Cookie"), now);
    const reply = await route({ storage, sql: storage.sql, env, now, request, body: request.method === "POST" ? await readJsonObject(request, route.maxBody ?? MAX_BODY_BYTES) : {}, session, guest });
    const cookie = await replyCookie(env, storage.sql, reply, session, now);
    for (const value of [...(cookie ? [cookie] : []), ...(reply.cookies ?? [])]) headers.append("Set-Cookie", value);
    if (reply.googleReturn === undefined) return Response.json(reply.body, { headers });
    headers.set("Location", `${env.APP_ORIGIN ?? ""}/?google=${encodeURIComponent(reply.googleReturn)}`);
    return new Response(null, { status: 302, headers });
  } catch (error) {
    if (error instanceof Refused) {
      // A busy refusal carries its wait as the Retry-After header, as the room and backup busy replies do, not in the body.
      const { retryAfter, ...detail } = error.detail;
      if (error.status === 429 && typeof retryAfter === "number") headers.set("Retry-After", String(retryAfter));
      return Response.json({ error: error.reason, ...(error.status === 429 ? detail : error.detail) }, { status: error.status, headers });
    }
    throw error;
  }
}
