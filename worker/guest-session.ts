import { fromBase64Url, randomBytes, toBase64Url, utf8 } from "./bytes";
import { cookieValue, hmacKey } from "./session";

/**
 * A guest with no account (docs/PLAN-signin-guest.md 3.2): what the `mls_guest` cookie proves is which guest id this phone
 * is, under which `guests.version`, and when it was issued. It never stands for an account: `signedIn` never reads it,
 * and the `guest:` prefix on the signed text keeps a session or a code value from passing as one.
 */
export interface GuestSession {
  guestId: string;
  version: number;
  issuedAt: number;
}

const COOKIE = "mls_guest";
const DAY_MS = 24 * 60 * 60 * 1000;
/** A pass's 7 days plus a day of clock slack. The pass end in the Room is what counts; the cookie only says who is asking. */
const LIFETIME_MS = 8 * DAY_MS;
const CLOCK_SLACK_MS = 5 * 60 * 1000;
const ATTRIBUTES = "Path=/; HttpOnly; Secure; SameSite=Lax";

/** `guest_` and 22 base64url characters: the shape of a pass id, never an account id (a 26-character ULID). */
export const GUEST_ID = /^guest_[A-Za-z0-9_-]{22}$/;
const WHOLE = /^(0|[1-9][0-9]{0,15})$/;

export const newGuestId = () => `guest_${toBase64Url(randomBytes(16))}`;

const payload = (guest: GuestSession) => `${guest.guestId}.${guest.version}.${guest.issuedAt}`;
const signedText = (text: string) => utf8(`guest:${text}`);

export async function signGuest(secret: string | undefined, guest: GuestSession): Promise<string> {
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), signedText(payload(guest)));
  return `${payload(guest)}.${toBase64Url(new Uint8Array(signature))}`;
}

/** The guest in a `Cookie` header, or null when it is missing, malformed, tampered with, or past its 8 days. */
export async function readGuest(secret: string | undefined, cookieHeader: string | null, now: number): Promise<GuestSession | null> {
  const key = await hmacKey(secret);
  const parts = cookieValue(cookieHeader, COOKIE).split(".");
  if (parts.length !== 4) return null;
  const [guestId, versionText, issuedText, signatureText] = parts;
  if (!GUEST_ID.test(guestId) || !WHOLE.test(versionText) || !WHOLE.test(issuedText)) return null;
  const guest = { guestId, version: Number(versionText), issuedAt: Number(issuedText) };
  const signature = fromBase64Url(signatureText);
  if (!signature || !Number.isSafeInteger(guest.version) || !Number.isSafeInteger(guest.issuedAt)) return null;
  if (!(await crypto.subtle.verify("HMAC", key, signature, signedText(parts.slice(0, 3).join("."))))) return null;
  if (now >= guest.issuedAt + LIFETIME_MS || guest.issuedAt > now + CLOCK_SLACK_MS) return null;
  return guest;
}

export const guestCookie = (value: string) => `${COOKIE}=${value}; ${ATTRIBUTES}; Max-Age=${LIFETIME_MS / 1000}`;

export const CLEARED_GUEST_COOKIE = `${COOKIE}=; ${ATTRIBUTES}; Max-Age=0`;
