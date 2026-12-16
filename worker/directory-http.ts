import type { Env } from "./index";
import { readJsonObject, Refused } from "./refused";
import { readGuest, type GuestSession } from "./guest-session";
import { CLEARED_COOKIE, needsRenewal, readSession, sessionCookie, signSession, type Session } from "./session";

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
  /** The `mls_guest` cookie as signed, not yet matched to its `guests` row. Only `caller` reads it. */
  guest: GuestSession | null;
}

/** A JSON `body`, or for a browser coming back from Google, `googleReturn`: the word the app shows once it is sent back there. */
export type Reply = ({ body: unknown; googleReturn?: undefined } | { googleReturn: string; body?: undefined }) & { signIn?: User; signOut?: true; cookies?: string[] };

/** The caller's users row as it is now, or null once another request has moved its `session_version` on. */
export function currentUser(sql: SqlStorage, session: Session | null): User | null {
  const user = session ? userById(sql, session.userId) : undefined;
  return user && user.session_version === session?.version ? user : null;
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

/** Who is asking on a route a guest may reach: an account, or a guest with no account (docs/PLAN-signin-guest.md 3.2). */
export type Caller = { id: string; name: string; kind: "account" | "guest" };

/** The caller, or null for a phone with no current session and no current guest cookie. A current session always wins. */
export function callerOrNobody(c: Context): Caller | null {
  const user = currentUser(c.sql, c.session);
  if (user) return { id: user.user_id, name: user.display_name, kind: "account" };
  if (!c.guest) return null;
  const row = c.sql.exec<{ version: number }>(`SELECT version FROM guests WHERE guest_id = ?`, c.guest.guestId).toArray()[0];
  return row && row.version === c.guest.version ? { id: c.guest.guestId, name: "", kind: "guest" } : null;
}

/**
 * The account when the session is current, else the guest whose cookie verifies and whose row has that version, else
 * `401 signed-out`. Only the routes a guest may reach call this; every other route stays on `signedIn`.
 */
export function caller(c: Context): Caller {
  const found = callerOrNobody(c);
  if (!found) throw new Refused("signed-out", 401);
  return found;
}

/** `maxBody` is for the one route whose body carries whole charts. Every other body is capped at 16 KB. */
export type Route = ((c: Context) => Promise<Reply>) & { maxBody?: number };

/** The cookie a reply sets: a new session on sign-in, a cleared one on sign-out, or a renewed one for a session older than a day. */
async function replyCookie(env: Env, sql: SqlStorage, reply: Reply, session: Session | null, now: number): Promise<string | null> {
  if (reply.signOut) return CLEARED_COOKIE;
  if (reply.signIn) return sessionCookie(await signSession(env.SESSION_SECRET, { userId: reply.signIn.user_id, version: reply.signIn.session_version, issuedAt: now }));
  if (session && needsRenewal(session, now) && currentUser(sql, session)) return sessionCookie(await signSession(env.SESSION_SECRET, { ...session, issuedAt: now }));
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
      if (error.status === 429 && typeof error.detail.retryAfter === "number") headers.set("Retry-After", String(error.detail.retryAfter));
      return Response.json({ error: error.reason, ...error.detail }, { status: error.status, headers });
    }
    throw error;
  }
}
