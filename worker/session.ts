import { fromBase64Url, randomBytes, toBase64Url, utf8 } from "./bytes";
import { Refused } from "./refused";

/**
 * What a signed-in phone's cookie proves: who it is, which `session_version` it was issued under, and when.
 * `sid` names this one sign-in, so plain Sign out can end it alone; a daily renewal keeps it. `signedInAt` is when that
 * sign-in happened (a renewal keeps it too), so "signed in the last 10 minutes" cannot be met by a renewed copy.
 * Cookies from before session ids (`userId.version.issuedAt.signature`) carry neither and still verify.
 */
export interface Session {
  userId: string;
  version: number;
  issuedAt: number;
  sid?: string;
  signedInAt?: number;
}

const COOKIE = "mls_session";
const DAY_MS = 24 * 60 * 60 * 1000;
const LIFETIME_MS = 90 * DAY_MS;
const RENEW_AFTER_MS = DAY_MS;
const CLOCK_SLACK_MS = 5 * 60 * 1000;
const ATTRIBUTES = "Path=/; HttpOnly; Secure; SameSite=Lax";
const SID_BYTES = 16;
const SID = /^[A-Za-z0-9_-]{1,64}$/;
const FRESH_MS = 10 * 60 * 1000;

/** A new sign-in's session id: 16 random bytes, base64url. */
export const newSid = () => toBase64Url(randomBytes(SID_BYTES));

/**
 * The name a revoked session is stored under: its `sid`, or for a cookie from before session ids its exact
 * `version` and `issuedAt`. A renewal of an old cookie takes this name as its `sid`, so the renewed copy and the
 * original are one session.
 */
export const sessionKey = (session: Session) => session.sid ?? `old-${session.version}-${session.issuedAt}`;

/** True when the session came from a sign-in in the last 10 minutes. A renewal or an old cookie never counts. */
export const freshSession = (session: Session | null, now: number) =>
  !!session?.signedInAt && session.signedInAt <= now + CLOCK_SLACK_MS && now - session.signedInAt < FRESH_MS;

export async function hmacKey(secret: string | undefined): Promise<CryptoKey> {
  if (!secret || secret.length < 32) throw new Refused("not-configured", 503);
  return crypto.subtle.importKey("raw", utf8(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

/** The value of cookie `name` in a `Cookie` header, or "" when it isn't there. */
export function cookieValue(header: string | null, name: string): string {
  return (
    header
      ?.split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${name}=`))
      ?.slice(name.length + 1) ?? ""
  );
}

const payload = (session: Session) =>
  session.sid === undefined ? `${session.userId}.${session.version}.${session.issuedAt}` : `${session.userId}.${session.version}.${session.issuedAt}.${session.sid}.${session.signedInAt ?? 0}`;

export async function signSession(secret: string | undefined, session: Session): Promise<string> {
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), utf8(payload(session)));
  return `${payload(session)}.${toBase64Url(new Uint8Array(signature))}`;
}

/** The session in a `Cookie` header, or null when it is missing, tampered with, or past its 90 days. */
export async function readSession(secret: string | undefined, cookieHeader: string | null, now: number): Promise<Session | null> {
  const key = await hmacKey(secret);
  const parts = cookieValue(cookieHeader, COOKIE).split(".");
  if (parts.length !== 4 && parts.length !== 6) return null;
  const [userId, versionText, issuedText] = parts;
  const session: Session = { userId, version: Number(versionText), issuedAt: Number(issuedText) };
  if (parts.length === 6) {
    session.sid = parts[3];
    session.signedInAt = Number(parts[4]);
    if (!SID.test(session.sid) || !Number.isSafeInteger(session.signedInAt) || session.signedInAt < 0) return null;
  }
  const signature = fromBase64Url(parts[parts.length - 1]);
  if (!signature || !Number.isSafeInteger(session.version) || !Number.isSafeInteger(session.issuedAt)) return null;
  if (!(await crypto.subtle.verify("HMAC", key, signature, utf8(parts.slice(0, -1).join("."))))) return null;
  if (now >= session.issuedAt + LIFETIME_MS || session.issuedAt > now + CLOCK_SLACK_MS) return null;
  return session;
}

export const needsRenewal = (session: Session, now: number) => now - session.issuedAt > RENEW_AFTER_MS;

/** The same session issued again now: same `sid` (an old cookie's takes its `sessionKey`), same `signedInAt`. */
export const renewed = (session: Session, now: number): Session => ({ ...session, issuedAt: now, sid: sessionKey(session), signedInAt: session.signedInAt ?? 0 });

export const sessionCookie = (value: string) => `${COOKIE}=${value}; ${ATTRIBUTES}; Max-Age=${LIFETIME_MS / 1000}`;

export const CLEARED_COOKIE = `${COOKIE}=; ${ATTRIBUTES}; Max-Age=0`;
