import { fromBase64Url, toBase64Url, utf8 } from "./bytes";
import { cookieValue, hmacKey } from "./session";

/**
 * What a guest phone's cookie proves: which guest it is and which `guests.version` it was issued under, with no account
 * behind it (docs/PLAN-signin-guest.md 3.2). Only accepting a live guest pass makes one (`POST /api/guest/claim`).
 */
export interface GuestSession {
  guestId: string;
  version: number;
  issuedAt: number;
}

const COOKIE = "mls_guest";
const DAY_MS = 24 * 60 * 60 * 1000;
/** The 7-day pass plus a day of clock slack. The pass end in the Room is what counts; the cookie only says who asks. */
const LIFETIME_MS = 8 * DAY_MS;
const CLOCK_SLACK_MS = 5 * 60 * 1000;
const ATTRIBUTES = "Path=/; HttpOnly; Secure; SameSite=Lax";

/** `guest_` and 22 base64url characters: 16 random bytes, never the 26-character shape of an account id. */
export const GUEST_ID = /^guest_[A-Za-z0-9_-]{22}$/;

export const isGuestId = (id: string) => GUEST_ID.test(id);

/** The `guest:` prefix keeps the signed text apart from a session's and a code's, so none can pass as another. */
const signedText = (guest: GuestSession) => `guest:${guest.guestId}.${guest.version}.${guest.issuedAt}`;

export async function signGuest(secret: string | undefined, guest: GuestSession): Promise<string> {
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), utf8(signedText(guest)));
  return `${guest.guestId}.${guest.version}.${guest.issuedAt}.${toBase64Url(new Uint8Array(signature))}`;
}

/** The guest in a `Cookie` header, or null when it is missing, malformed, tampered with, or past its 8 days. */
export async function readGuest(secret: string | undefined, cookieHeader: string | null, now: number): Promise<GuestSession | null> {
  const key = await hmacKey(secret);
  const parts = cookieValue(cookieHeader, COOKIE).split(".");
  if (parts.length !== 4) return null;
  const [guestId, versionText, issuedText, signatureText] = parts;
  if (!isGuestId(guestId) || !/^[1-9][0-9]{0,8}$/.test(versionText) || !/^[1-9][0-9]{0,15}$/.test(issuedText)) return null;
  const guest = { guestId, version: Number(versionText), issuedAt: Number(issuedText) };
  const signature = fromBase64Url(signatureText);
  if (!signature || signature.length !== 32 || !Number.isSafeInteger(guest.issuedAt)) return null;
  if (!(await crypto.subtle.verify("HMAC", key, signature, utf8(signedText(guest))))) return null;
  if (now >= guest.issuedAt + LIFETIME_MS || guest.issuedAt > now + CLOCK_SLACK_MS) return null;
  return guest;
}

export const guestCookie = (value: string) => `${COOKIE}=${value}; ${ATTRIBUTES}; Max-Age=${LIFETIME_MS / 1000}`;
