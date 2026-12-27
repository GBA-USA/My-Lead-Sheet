import { fromBase64Url, toBase64Url, utf8 } from "./bytes";
import { signedIn, type Context, type User } from "./directory-http";
import { Refused } from "./refused";
import { freshSession } from "./session";

export const SALT_BYTES = 16;
export const KEY_BYTES = 32;

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const FREE_MISSES = 5;
const WAIT_MINUTES = [1, 5, 15, 60];
const ADDRESS_MISSES = 30;
const ADDRESS_WINDOW_MINUTES = 10;
const ADDRESS_WAIT_MINUTES = 15;

/** How wrong tries on one counter turn into a wait. A wait never grows past 60 minutes, so nobody is locked out for good. */
export interface WaitRule {
  windowMs: number;
  waitMs(misses: number): number;
}

/** The pepper (a Worker secret) and the rules for waits. `PASSWORD_MINUTE_MS` shortens a minute for checks. */
export interface PasswordSecrets {
  pepper: CryptoKey;
  forName: WaitRule;
  forAddress: WaitRule;
}

type PasswordEnv = { PASSWORD_PEPPER?: string; PASSWORD_MINUTE_MS?: string };

const pepperOf = (env: PasswordEnv) => (env.PASSWORD_PEPPER && env.PASSWORD_PEPPER.length >= 32 ? env.PASSWORD_PEPPER : null);

export const hasPepper = (env: PasswordEnv) => pepperOf(env) !== null;

export async function passwordSecrets(env: PasswordEnv): Promise<PasswordSecrets> {
  const pepper = pepperOf(env);
  if (!pepper) throw new Refused("not-configured", 503);
  const minute = Number(env.PASSWORD_MINUTE_MS) || MINUTE_MS;
  return {
    pepper: await crypto.subtle.importKey("raw", utf8(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]),
    forName: { windowMs: DAY_MS, waitMs: (misses) => (misses < FREE_MISSES ? 0 : WAIT_MINUTES[Math.min(misses - FREE_MISSES, WAIT_MINUTES.length - 1)] * minute) },
    forAddress: { windowMs: ADDRESS_WINDOW_MINUTES * minute, waitMs: (misses) => (misses < ADDRESS_MISSES ? 0 : ADDRESS_WAIT_MINUTES * minute) },
  };
}

const mac = async (pepper: CryptoKey, bytes: Uint8Array) => new Uint8Array(await crypto.subtle.sign("HMAC", pepper, bytes));

/** What the Directory stores for a password: HMAC-SHA256(pepper, the phone's PBKDF2 result). */
export const keyMac = async (secrets: PasswordSecrets, key: Uint8Array) => toBase64Url(await mac(secrets.pepper, key));

/** The salt answer for an @name with no password: derived from the name, so it is the same every time and looks like a real one. */
export const madeUpSalt = async (secrets: PasswordSecrets, handle: string) => toBase64Url((await mac(secrets.pepper, utf8(`salt:${handle}`))).slice(0, SALT_BYTES));

/** The key a wait counter is stored under, so a typed @name or a network address is never kept as written. */
export const counterKey = async (secrets: PasswordSecrets, kind: "name" | "address" | "mail" | "mail-address", value: string) => toBase64Url(await mac(secrets.pepper, utf8(`${kind}:${value}`)));

export function sameText(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) diff |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  return diff === 0;
}

/** A base64url field of the request body, refused `bad-request` when missing or not `length` bytes. */
export function bytesField(source: unknown, name: string, length?: number): Uint8Array {
  const value = typeof source === "object" && source !== null ? (source as Record<string, unknown>)[name] : undefined;
  const bytes = typeof value === "string" ? fromBase64Url(value) : null;
  if (!bytes || (length !== undefined && bytes.length !== length)) throw new Refused("bad-request");
  return bytes;
}

export type Counter = { key: string; rule: WaitRule };

/** The wrong-try counter of the caller's network address. None when Cloudflare gives no address, so one caller can never hold up everyone. */
export async function addressCounter(c: Context, secrets: PasswordSecrets): Promise<Counter[]> {
  const address = c.request.headers.get("CF-Connecting-IP");
  return address ? [{ key: await counterKey(secrets, "address", address), rule: secrets.forAddress }] : [];
}

/** How long a counter must still wait, from its latest wrong try and how many came in the rule's window before it. */
function waitLeft(sql: SqlStorage, counter: string, rule: WaitRule, now: number): number {
  const { latest, misses } = sql
    .exec<{ latest: number | null; misses: number }>(
      `SELECT latest, (SELECT count(*) FROM password_misses WHERE counter = ?1 AND at > latest - ?2) AS misses
       FROM (SELECT max(at) AS latest FROM password_misses WHERE counter = ?1)`,
      counter,
      rule.windowMs,
    )
    .one();
  return latest === null ? 0 : Math.max(0, latest + rule.waitMs(misses) - now);
}

export const longestWait = (c: Context, counters: Counter[]) => Math.max(0, ...counters.map(({ key, rule }) => waitLeft(c.sql, key, rule, c.now)));

/** Records a wrong password try on each counter and drops tries older than the longest window. Returns the wait it starts. */
export function recordMiss(c: Context, secrets: PasswordSecrets, counters: Counter[]): number {
  c.sql.exec(`DELETE FROM password_misses WHERE at <= ?`, c.now - secrets.forName.windowMs);
  for (const { key } of counters) c.sql.exec(`INSERT INTO password_misses (counter, at) VALUES (?, ?)`, key, c.now);
  return longestWait(c, counters);
}

/** What a password change or account delete is proven with: the MAC of the phone's `currentKey` (null when none was sent), and the @name's wait counter. */
export type Proof = { mac: string | null; secrets: PasswordSecrets | null; name: Counter | null };

/** Reads the proof before the write's transaction (the MACs are async). */
export async function readProof(c: Context): Promise<Proof> {
  const user = signedIn(c);
  const secrets = hasPepper(c.env) ? await passwordSecrets(c.env) : null;
  const mac = secrets && c.body.currentKey !== undefined ? await keyMac(secrets, bytesField(c.body, "currentKey", KEY_BYTES)) : null;
  return { mac, secrets, name: secrets ? { key: await counterKey(secrets, "name", user.handle), rule: secrets.forName } : null };
}

/**
 * Inside the write's transaction: with a password row, the `currentKey` must match it; with none (Google or passkey
 * only), the session must come from a sign-in in the last 10 minutes. Returns the refusal rather than throwing, so the
 * miss is recorded outside the transaction that would roll it back.
 */
export function proofProblem(c: Context, user: User, proof: Proof): "wrong-password" | "reauth-needed" | null {
  const stored = c.sql.exec<{ key_mac: string }>(`SELECT key_mac FROM passwords WHERE user_id = ?`, user.user_id).toArray()[0];
  if (stored) return proof.mac && sameText(stored.key_mac, proof.mac) ? null : "wrong-password";
  return freshSession(c.session, c.now) ? null : "reauth-needed";
}

/** Refuses a failed proof. A wrong current password counts as a miss on the @name's counter; a miss during its wait is `wait` (429). */
export function refuseProof(c: Context, problem: "wrong-password" | "reauth-needed", proof: Proof): never {
  if (problem === "reauth-needed") throw new Refused("reauth-needed", 403);
  if (!proof.secrets || !proof.name) throw new Refused("wrong-password", 401);
  const waiting = longestWait(c, [proof.name]);
  const started = recordMiss(c, proof.secrets, [proof.name]);
  if (waiting > 0) throw new Refused("wait", 429, { waitMs: started });
  throw new Refused("wrong-password", 401, started > 0 ? { waitMs: started } : {});
}
