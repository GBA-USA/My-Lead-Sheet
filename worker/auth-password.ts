import type { SignInName } from "../src/email";
import { fromBase64Url, toBase64Url, utf8 } from "./bytes";
import { revokedSession, signedIn, type Context, type Reply, type User } from "./directory-http";
import { Refused } from "./refused";
import { callerNetwork, countUse, dailyMisses, fullFor, type RequestCounter } from "./request-limits";
import { cookieValue, freshSession, hmacKey, sessionKey, type Session } from "./session";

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

/** The wrong-try counter of the caller's network. None when Cloudflare gives no address, so one caller can never hold up everyone. */
export async function addressCounter(c: Context, secrets: PasswordSecrets): Promise<Counter[]> {
  const network = callerNetwork(c);
  return network ? [{ key: await counterKey(secrets, "address", network), rule: secrets.forAddress }] : [];
}

/** The password row of the account a typed sign-in name belongs to. One indexed lookup for an email or an @name, found or not. */
export function passwordOwner(sql: SqlStorage, typed: SignInName) {
  type Owner = { user_id: string; salt: string; key_mac: string };
  const found =
    typed.kind === "email"
      ? sql.exec<Owner>(`SELECT p.user_id, p.salt, p.key_mac FROM account_emails e JOIN passwords p ON p.user_id = e.user_id WHERE e.email = ?`, typed.email)
      : sql.exec<Owner>(`SELECT p.user_id, p.salt, p.key_mac FROM users u JOIN passwords p ON p.user_id = u.user_id WHERE u.handle = ?`, typed.handle);
  return found.toArray()[0];
}

/**
 * The wait counters for one try: the name as typed, an email or an @name, and the network address. An account's two names
 * wait apart: a wait they shared would tell a stranger that an email and an @name are one account.
 */
export async function passwordCounters(c: Context, secrets: PasswordSecrets, typed: string): Promise<{ name: Counter; all: Counter[] }> {
  const name = { key: await counterKey(secrets, "name", typed), rule: secrets.forName };
  return { name, all: [name, ...(await addressCounter(c, secrets))] };
}

export const typedText = (typed: SignInName) => (typed.kind === "email" ? typed.email : typed.handle);

const DEVICE_COOKIE = "mls_device";
const DEVICE_ATTRIBUTES = "Path=/api/auth; HttpOnly; Secure; SameSite=Lax";
const DEVICE_DAYS = 90;
/** Bandmates who take turns on one phone each keep a mark on it. */
const DEVICE_MARKS = 4;

const deviceMarks = (c: Context) => cookieValue(c.request.headers.get("Cookie"), DEVICE_COOKIE).split("~").slice(0, DEVICE_MARKS);

const markText = (userId: string, id: string, at: string) => utf8(`device:${userId}:${id}:${at}`);

/** The id in a mark this server signed for `userId` in the last 90 days, or null. */
async function markedDevice(c: Context, key: CryptoKey, userId: string, mark: string): Promise<string | null> {
  const [id = "", at = "", signature = ""] = mark.split(".");
  const valid = await crypto.subtle.verify("HMAC", key, fromBase64Url(signature) ?? new Uint8Array(), markText(userId, id, at));
  return valid && c.now < Number(at) + DEVICE_DAYS * DAY_MS ? id : null;
}

/**
 * The id of the sign-in this phone had on the account, or null for a phone the account has not used. A session cookie
 * proves it even after Sign out everywhere ended it, and the mark Sign out leaves proves it after that.
 * An unknown name (`userId` "") takes the same steps.
 */
export async function knownDevice(c: Context, userId: string): Promise<string | null> {
  const key = await hmacKey(c.env.SESSION_SECRET);
  const marked = await Promise.all(deviceMarks(c).map((mark) => markedDevice(c, key, userId, mark)));
  if (c.session?.userId === userId && !revokedSession(c.sql, c.session)) return sessionKey(c.session);
  return marked.find((id) => id !== null) ?? null;
}

/** The cookie Sign out leaves, so this phone still counts as one the account has used. Read only by sign-in with a password. */
async function deviceCookie(c: Context, session: Session): Promise<string> {
  const key = await hmacKey(c.env.SESSION_SECRET);
  const id = sessionKey(session);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, markText(session.userId, id, String(c.now))));
  const others: string[] = [];
  for (const mark of deviceMarks(c)) if (mark && (await markedDevice(c, key, session.userId, mark)) === null) others.push(mark);
  const marks = [`${id}.${c.now}.${toBase64Url(signature)}`, ...others].slice(0, DEVICE_MARKS);
  return `${DEVICE_COOKIE}=${marks.join("~")}; ${DEVICE_ATTRIBUTES}; Max-Age=${(DEVICE_DAYS * DAY_MS) / 1000}`;
}

/** What a sign-out leaves on the phone. Nothing for a session already signed out, so a copy of its cookie earns no mark. */
export const leftOnPhone = async (c: Context): Promise<Pick<Reply, "cookies">> => (c.session && !revokedSession(c.sql, c.session) ? { cookies: [await deviceCookie(c, c.session)] } : {});

/** The day's wrong passwords on one phone the account has used. No other phone's tries count there. */
export const deviceMisses = (c: Context, userId: string, device: string) => dailyMisses(c, `device:${userId}:${device}`);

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

/** Counts one wrong password and refuses it: `wrong-password` (401), or `wait` (429) when it came during a wait on the name or after the day's last try. */
export function refuseMiss(c: Context, secrets: PasswordSecrets, name: Counter, counters: Counter[], daily: RequestCounter): never {
  const dayWait = fullFor(c, daily);
  const waiting = longestWait(c, [name]) > 0 || dayWait > 0;
  const started = recordMiss(c, secrets, counters);
  if (dayWait === 0) countUse(c, daily);
  if (waiting) throw new Refused("wait", 429, { waitMs: Math.max(started, dayWait) });
  throw new Refused("wrong-password", 401, started > 0 ? { waitMs: started } : {});
}

/** What a change to the account is proven with: the MAC of the phone's `currentKey` (null when none was sent), the @name's wait counter, and this phone's wrong tries today. */
export type Proof = { mac: string | null; password: { secrets: PasswordSecrets; name: Counter; daily: RequestCounter } | null };

/** Reads the proof before the write's transaction (the MACs are async). */
export async function readProof(c: Context): Promise<Proof> {
  const user = signedIn(c);
  const secrets = hasPepper(c.env) ? await passwordSecrets(c.env) : null;
  if (!secrets) return { mac: null, password: null };
  const mac = c.body.currentKey !== undefined ? await keyMac(secrets, bytesField(c.body, "currentKey", KEY_BYTES)) : null;
  const name = { key: await counterKey(secrets, "name", user.handle), rule: secrets.forName };
  return { mac, password: { secrets, name, daily: await deviceMisses(c, user.user_id, sessionKey(c.session!)) } };
}

/**
 * Inside the write's transaction: with a password row, the `currentKey` must match it and this phone must have tries
 * left today; with none (Google or passkey only), the session must come from a sign-in in the last 10 minutes. Returns
 * the refusal rather than throwing, so the miss is recorded outside the transaction that would roll it back.
 */
export function proofProblem(c: Context, user: User, proof: Proof): "wrong-password" | "reauth-needed" | null {
  const stored = c.sql.exec<{ key_mac: string }>(`SELECT key_mac FROM passwords WHERE user_id = ?`, user.user_id).toArray()[0];
  if (stored) return proof.password && proof.mac && fullFor(c, proof.password.daily) === 0 && sameText(stored.key_mac, proof.mac) ? null : "wrong-password";
  return freshSession(c.session, c.now) ? null : "reauth-needed";
}

/** Refuses a failed proof. A wrong current password counts as a miss on the @name's counter and this phone's. */
export function refuseProof(c: Context, problem: "wrong-password" | "reauth-needed", proof: Proof): never {
  if (problem === "reauth-needed") throw new Refused("reauth-needed", 403);
  if (!proof.password) throw new Refused("wrong-password", 401);
  const { secrets, name, daily } = proof.password;
  refuseMiss(c, secrets, name, [name], daily);
}

/**
 * Runs `change` on the caller's account once they prove it is theirs, as `proofProblem` asks, in one transaction.
 * Every route that adds, connects or removes a way to sign in goes through here. An account with no way yet has nothing
 * to prove with, so its first one is free.
 */
export async function withProof<T>(c: Context, change: (user: User) => T): Promise<T> {
  const proof = await readProof(c);
  const outcome = c.storage.transactionSync(() => {
    const user = signedIn(c);
    const problem = hasWay(c, user) ? proofProblem(c, user, proof) : null;
    return problem ? { problem } : { done: change(user) };
  });
  if (outcome.problem) refuseProof(c, outcome.problem, proof);
  return outcome.done as T;
}

const hasWay = (c: Context, user: User) =>
  c.sql
    .exec(`SELECT 1 FROM passkeys WHERE user_id = ?1 UNION ALL SELECT 1 FROM google_logins WHERE user_id = ?1 UNION ALL SELECT 1 FROM passwords WHERE user_id = ?1 LIMIT 1`, user.user_id)
    .toArray().length > 0;
