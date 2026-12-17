import { handleFromName, normalizeHandle, reservedHandle } from "../src/handle";
import { authorizeUrl, googleClient, identityFromCode, type GoogleClient } from "./auth-google";
import { counterKey, hasPepper, KEY_BYTES, keyMac, madeUpSalt, passwordSecrets, SALT_BYTES, sameText, type PasswordSecrets, type WaitRule } from "./auth-password";
import { clientChallenge, creationOptions, relyingParty, requestOptions, verifyAssertion, verifyRegistration, type Ceremony } from "./auth-passkey";
import { fromBase64Url, randomBytes, toBase64Url } from "./bytes";
import type { Env } from "./index";
import { currentUser, signedIn, userById, type Context, type Reply, type Route, type User } from "./directory-http";
import { Refused } from "./refused";
import { cookieValue, freshSession, sessionKey } from "./session";
import { deleteAccount, heldHandle, handlesInUse } from "./account-delete";

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    user_id TEXT PRIMARY KEY,
    handle TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    session_version INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS passkeys (
    credential_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users (user_id),
    public_key BLOB NOT NULL,
    sign_count INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS passkeys_by_user ON passkeys (user_id)`,
  `CREATE TABLE IF NOT EXISTS backup_codes (
    user_id TEXT NOT NULL REFERENCES users (user_id),
    code_hash TEXT NOT NULL,
    used_at INTEGER,
    PRIMARY KEY (user_id, code_hash)
  )`,
  `CREATE TABLE IF NOT EXISTS challenges (
    challenge TEXT PRIMARY KEY,
    purpose TEXT NOT NULL,
    user_id TEXT NOT NULL,
    display_name TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS open_rooms (
    user_id TEXT NOT NULL,
    room_id TEXT NOT NULL,
    PRIMARY KEY (user_id, room_id)
  )`,
  `CREATE TABLE IF NOT EXISTS room_closes (
    user_id TEXT NOT NULL,
    room_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    PRIMARY KEY (user_id, room_id)
  )`,
  `CREATE TABLE IF NOT EXISTS google_logins (
    sub TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users (user_id),
    email TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS google_logins_by_user ON google_logins (user_id)`,
  `CREATE TABLE IF NOT EXISTS passwords (
    user_id TEXT PRIMARY KEY REFERENCES users (user_id),
    salt TEXT NOT NULL,
    key_mac TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS password_misses (
    counter TEXT NOT NULL,
    at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS password_misses_by_counter ON password_misses (counter, at)`,
  `CREATE INDEX IF NOT EXISTS password_misses_by_time ON password_misses (at)`,
  `CREATE TABLE IF NOT EXISTS held_handles (
    handle TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    held_until INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS revoked_sessions (
    user_id TEXT NOT NULL,
    sid TEXT NOT NULL,
    until INTEGER NOT NULL,
    PRIMARY KEY (user_id, sid)
  )`,
  `CREATE INDEX IF NOT EXISTS revoked_sessions_by_until ON revoked_sessions (until)`,
];

/** How long a revoked session id is kept: past that, every copy of its cookie has run out on its own. */
const REVOKED_KEEP_MS = 90 * 24 * 60 * 60 * 1000;

type PasskeyRow = { credential_id: string; user_id: string; public_key: ArrayBuffer; sign_count: number; created_at: number; last_used_at: number | null };
type ChallengeRow = { purpose: Purpose; user_id: string; display_name: string; expires_at: number };
type Purpose = "create" | "add" | "sign-in" | "google" | "google-link";
type WayKind = "passkey" | "google" | "password";
type Way = { kind: WayKind; id: string; detail?: string; createdAt: number; lastUsedAt: number | null };

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const ROOM_CLOSE_RETRY_MS = 30 * 1000;
const GOOGLE_COOKIE = "mls_google";
const GOOGLE_COOKIE_ATTRIBUTES = "Path=/api/auth/google; HttpOnly; Secure; SameSite=Lax";
const PASSWORD_WAY_ID = "password";
const PREVIEW_NAME = "Band member";

const crockford = (bytes: Uint8Array) => Array.from(bytes, (byte) => CROCKFORD[byte & 31]).join("");

function ulid(now: number): string {
  let time = "";
  for (let rest = now, index = 0; index < 10; index += 1, rest = Math.floor(rest / 32)) time = CROCKFORD[rest % 32] + time;
  return time + crockford(randomBytes(16));
}

export function createAccountTables(sql: SqlStorage) {
  for (const statement of SCHEMA) sql.exec(statement);
  // A queued close names one session (`sid`) for plain Sign out, or none ('') for a `session_version` close. Added only when missing; no row is rewritten.
  const closeColumns = sql.exec<{ name: string }>(`PRAGMA table_info("room_closes")`).toArray().map((row) => row.name);
  if (!closeColumns.includes("sid")) sql.exec(`ALTER TABLE room_closes ADD COLUMN sid TEXT NOT NULL DEFAULT ''`);
}

/** Bidi controls and zero-width characters, which can hide a name or flip the text around it. */
const HIDDEN = /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C\u200B\u200C\u2060\uFEFF]/g;
/** A zero-width joiner, except one inside an emoji sequence (woman + joiner + laptop, or a family of three), which it holds together. */
const LOOSE_JOINER = /(?<!\p{Extended_Pictographic}(?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])?)\u200D|\u200D(?!\p{Extended_Pictographic})/gu;

/** A name with nothing hidden in it, its spaces trimmed and collapsed. */
const cleanName = (value: string) => value.replace(HIDDEN, "").replace(LOOSE_JOINER, "").trim().replace(/\s+/g, " ");

export function displayName(value: unknown): string {
  const name = typeof value === "string" ? cleanName(value) : "";
  if (name.length < 1 || name.length > 40) throw new Refused("bad-name");
  return name;
}

/**
 * A free lowercase @handle from the display name: "Sam Rivera" becomes samrivera, then samrivera2 on a clash. A name held after account delete is taken
 * until the hold ends, and a reserved one (src/handle.ts) is never free, so "Admin" becomes admin2.
 */
function freeHandle(sql: SqlStorage, name: string, now: number): string {
  const base = handleFromName(name) || "player";
  const taken = handlesInUse(sql, base, now);
  for (let n = 1; ; n += 1) {
    const handle = n === 1 ? base : `${base}${n}`;
    if (!taken.has(handle) && !reservedHandle(handle)) return handle;
  }
}

const previewOpen = (env: Env) => env.PREVIEW_OPEN_ACCESS === "1";

function previewHandle(sql: SqlStorage, now: number): string {
  for (;;) {
    const handle = `preview${crockford(randomBytes(4)).toLowerCase()}`;
    if (!sql.exec(`SELECT 1 FROM users WHERE handle = ?`, handle).toArray().length && !heldHandle(sql, handle, now)) return handle;
  }
}

/** A username someone picks with a password: their public @name, 3 to 20 of a-z and 0-9 (anything not a string reads as ""), and not a reserved one. */
function pickedHandle(value: unknown): string {
  const handle = normalizeHandle(value);
  if (!/^[a-z0-9]{3,20}$/.test(handle)) throw new Refused("bad-handle");
  if (reservedHandle(handle)) throw new Refused("handle-reserved");
  return handle;
}

function ways(sql: SqlStorage, userId: string): Way[] {
  const passkeys = sql
    .exec<PasskeyRow>(`SELECT * FROM passkeys WHERE user_id = ? ORDER BY created_at`, userId)
    .toArray()
    .map((row): Way => ({ kind: "passkey", id: row.credential_id, createdAt: row.created_at, lastUsedAt: row.last_used_at }));
  const google = sql
    .exec<{ sub: string; email: string; created_at: number; last_used_at: number | null }>(`SELECT * FROM google_logins WHERE user_id = ? ORDER BY created_at`, userId)
    .toArray()
    .map((row): Way => ({ kind: "google", id: row.sub, detail: row.email, createdAt: row.created_at, lastUsedAt: row.last_used_at }));
  const password = sql
    .exec<{ created_at: number }>(`SELECT created_at FROM passwords WHERE user_id = ?`, userId)
    .toArray()
    .map((row): Way => ({ kind: "password", id: PASSWORD_WAY_ID, createdAt: row.created_at, lastUsedAt: null }));
  return [...passkeys, ...google, ...password];
}

const REMOVE_WAY: Record<WayKind, (sql: SqlStorage, userId: string, id: string) => void> = {
  passkey: (sql, userId, id) => sql.exec(`DELETE FROM passkeys WHERE credential_id = ? AND user_id = ?`, id, userId),
  google: (sql, userId, id) => sql.exec(`DELETE FROM google_logins WHERE sub = ? AND user_id = ?`, id, userId),
  password: (sql, userId) => sql.exec(`DELETE FROM passwords WHERE user_id = ?`, userId),
};

function removeWay(c: Context, kind: WayKind): Reply {
  const user = signedIn(c);
  const list = ways(c.sql, user.user_id);
  if (!list.some((way) => way.kind === kind && way.id === c.body.id)) throw new Refused("not-found", 404);
  if (list.length <= 1) throw new Refused("last-way", 409);
  REMOVE_WAY[kind](c.sql, user.user_id, c.body.id as string);
  return { body: { account: accountView(c.sql, user) } };
}

function accountView(sql: SqlStorage, user: User) {
  return { userId: user.user_id, handle: user.handle, displayName: user.display_name, ways: ways(sql, user.user_id) };
}

function insertUser(c: Context, userId: string, name: string, handle = freeHandle(c.sql, name, c.now)): User {
  c.sql.exec(`INSERT INTO users (user_id, handle, display_name, created_at, session_version) VALUES (?, ?, ?, ?, 1)`, userId, handle, name, c.now);
  return userById(c.sql, userId);
}

/** Signs out every phone on the caller's account (`session_version` goes up) and closes its room sockets. Returns the user under the new version. */
async function bumpSession(c: Context): Promise<User> {
  const user = c.storage.transactionSync(() => {
    const user = signedIn(c);
    queueVersionClose(c, user);
    return user;
  });
  await closeRooms(c.storage, c.env);
  return userById(c.sql, user.user_id);
}

/** Moves `session_version` on and queues the close of every open room socket under older versions. Call inside a transaction, then `closeRooms`. */
export function queueVersionClose(c: Context, user: User): number {
  const version = user.session_version + 1;
  c.sql.exec(`UPDATE users SET session_version = ? WHERE user_id = ?`, version, user.user_id);
  c.sql.exec(
    `INSERT INTO room_closes (user_id, room_id, version) SELECT user_id, room_id, ? FROM open_rooms WHERE user_id = ?
     ON CONFLICT (user_id, room_id) DO UPDATE SET version = excluded.version, sid = ''`,
    version,
    user.user_id,
  );
  c.sql.exec(`DELETE FROM open_rooms WHERE user_id = ?`, user.user_id);
  return version;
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

function newChallenge(sql: SqlStorage, env: Env, now: number, purpose: Purpose, userId: string, name: string) {
  const ttlMs = (Number(env.CHALLENGE_TTL_SECONDS) || 300) * 1000;
  const challenge = toBase64Url(randomBytes(32));
  sql.exec(`DELETE FROM challenges WHERE expires_at <= ?`, now);
  sql.exec(`INSERT INTO challenges (challenge, purpose, user_id, display_name, expires_at) VALUES (?, ?, ?, ?, ?)`, challenge, purpose, userId, name, now + ttlMs);
  return { challenge, ttlMs };
}

/** Uses up the challenge the browser signed. A second use, an expired one, or one from another flow is refused. */
function takeChallenge(sql: SqlStorage, clientDataJSON: Uint8Array, ceremony: Ceremony, purpose: Purpose, env: Env, now: number): ChallengeRow {
  const challenge = clientChallenge(clientDataJSON, ceremony, relyingParty(env));
  const row = sql.exec<ChallengeRow>(`DELETE FROM challenges WHERE challenge = ? RETURNING purpose, user_id, display_name, expires_at`, challenge).toArray()[0];
  if (!row || row.purpose !== purpose) throw new Refused("wrong-challenge");
  if (row.expires_at <= now) throw new Refused("challenge-expired");
  return row;
}

function bytesField(source: unknown, name: string, length?: number): Uint8Array {
  const value = typeof source === "object" && source !== null ? (source as Record<string, unknown>)[name] : undefined;
  const bytes = typeof value === "string" ? fromBase64Url(value) : null;
  if (!bytes || (length !== undefined && bytes.length !== length)) throw new Refused("bad-request");
  return bytes;
}

/** The phone's password result as sent: `salt` (16 bytes it picked) and `key` (its 32-byte PBKDF2 output). */
async function passwordFields(c: Context, secrets: PasswordSecrets) {
  const salt = toBase64Url(bytesField(c.body, "salt", SALT_BYTES));
  return { salt, mac: await keyMac(secrets, bytesField(c.body, "key", KEY_BYTES)) };
}

function storePassword(c: Context, userId: string, password: { salt: string; mac: string }) {
  c.sql.exec(
    `INSERT INTO passwords (user_id, salt, key_mac, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET salt = excluded.salt, key_mac = excluded.key_mac`,
    userId,
    password.salt,
    password.mac,
    c.now,
  );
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

const googleCookie = (state: string, ttlMs: number) => `${GOOGLE_COOKIE}=${state}; ${GOOGLE_COOKIE_ATTRIBUTES}; Max-Age=${Math.ceil(ttlMs / 1000)}`;
const CLEARED_GOOGLE_COOKIE = `${GOOGLE_COOKIE}=; ${GOOGLE_COOKIE_ATTRIBUTES}; Max-Age=0`;

function requireGoogle(env: Env): { client: GoogleClient; secret: string } {
  const client = googleClient(env);
  if (!client || !env.SESSION_SECRET) throw new Refused("not-configured", 503);
  return { client, secret: env.SESSION_SECRET };
}

async function finishGoogle(c: Context, flow: ChallengeRow, state: string, code: string): Promise<Reply> {
  const { client, secret } = requireGoogle(c.env);
  const identity = await identityFromCode(client, secret, state, code, c.now);
  const linked = c.sql.exec<{ user_id: string }>(`SELECT user_id FROM google_logins WHERE sub = ?`, identity.sub).toArray()[0];
  const touch = (userId: string) =>
    c.sql.exec(
      `INSERT INTO google_logins (sub, user_id, email, created_at, last_used_at) VALUES (?1, ?2, ?3, ?4, ?4)
       ON CONFLICT (sub) DO UPDATE SET email = excluded.email, last_used_at = excluded.last_used_at`,
      identity.sub,
      userId,
      identity.email,
      c.now,
    );
  if (flow.purpose === "google-link") {
    const user = signedIn(c);
    if (user.user_id !== flow.user_id) throw new Refused("wrong-state");
    if (linked && linked.user_id !== user.user_id) throw new Refused("google-taken", 409);
    touch(user.user_id);
    return { googleReturn: "linked" };
  }
  if (linked) {
    touch(linked.user_id);
    return { googleReturn: "in", signIn: userById(c.sql, linked.user_id) };
  }
  // Cleaned again after the cut, which can leave a joiner with no emoji after it.
  const name = flow.display_name || cleanName(cleanName(identity.name).slice(0, 40)) || "Player";
  const user = c.storage.transactionSync(() => {
    const made = insertUser(c, ulid(c.now), name);
    touch(made.user_id);
    return made;
  });
  return { googleReturn: "new", signIn: user };
}

export type Counter = { key: string; rule: WaitRule };

/**
 * The wait counters for one try: the typed @name, and the network address when Cloudflare gives one.
 * Without an address there is no address counter, so one caller can never hold up everyone.
 */
async function passwordCounters(c: Context, secrets: PasswordSecrets, handle: string): Promise<{ name: Counter; all: Counter[] }> {
  const name = { key: await counterKey(secrets, "name", handle), rule: secrets.forName };
  const address = c.request.headers.get("CF-Connecting-IP");
  return { name, all: address ? [name, { key: await counterKey(secrets, "address", address), rule: secrets.forAddress }] : [name] };
}

const longestWait = (c: Context, counters: Counter[]) => Math.max(0, ...counters.map(({ key, rule }) => waitLeft(c.sql, key, rule, c.now)));

/** Records a wrong password try on each counter and drops tries older than the longest window. Returns the wait it starts. */
function recordMiss(c: Context, secrets: PasswordSecrets, counters: Counter[]): number {
  c.sql.exec(`DELETE FROM password_misses WHERE at <= ?`, c.now - secrets.forName.windowMs);
  for (const { key } of counters) c.sql.exec(`INSERT INTO password_misses (counter, at) VALUES (?, ?)`, key, c.now);
  return longestWait(c, counters);
}

function credentialId(body: Record<string, unknown>): string {
  if (typeof body.id !== "string" || !fromBase64Url(body.id)) throw new Refused("bad-request");
  return body.id;
}

/** Verifies a new passkey from `{id, clientDataJSON, attestationObject}` for this flow, and checks it is not already stored. */
async function registeredPasskey(c: Context, purpose: Purpose) {
  const id = credentialId(c.body);
  const challenge = takeChallenge(c.sql, bytesField(c.body, "clientDataJSON"), "webauthn.create", purpose, c.env, c.now);
  const passkey = await verifyRegistration(relyingParty(c.env), bytesField(c.body, "attestationObject"), id);
  if (c.sql.exec(`SELECT 1 FROM passkeys WHERE credential_id = ?`, id).toArray().length) throw new Refused("passkey-exists", 409);
  return { challenge, passkey };
}

function insertPasskey(sql: SqlStorage, userId: string, passkey: { credentialId: string; publicKey: Uint8Array; signCount: number }, now: number) {
  const key = passkey.publicKey.buffer.slice(passkey.publicKey.byteOffset, passkey.publicKey.byteOffset + passkey.publicKey.byteLength);
  sql.exec(`INSERT INTO passkeys (credential_id, user_id, public_key, sign_count, created_at) VALUES (?, ?, ?, ?, ?)`, passkey.credentialId, userId, key, passkey.signCount, now);
}

export const ACCOUNT_ROUTES: Record<string, Route> = {
  async "POST /api/auth/passkey/create/options"(c) {
    const name = displayName(c.body.name);
    const userId = ulid(c.now);
    const { challenge, ttlMs } = newChallenge(c.sql, c.env, c.now, "create", userId, name);
    const user = { id: userId, handle: freeHandle(c.sql, name, c.now), displayName: name };
    return { body: { options: creationOptions(relyingParty(c.env), challenge, user, [], ttlMs) } };
  },

  async "POST /api/auth/passkey/create/finish"(c) {
    const { challenge, passkey } = await registeredPasskey(c, "create");
    const user = c.storage.transactionSync(() => {
      const made = insertUser(c, challenge.user_id, challenge.display_name);
      insertPasskey(c.sql, challenge.user_id, passkey, c.now);
      return made;
    });
    return { body: { account: accountView(c.sql, user) }, signIn: user };
  },

  async "POST /api/auth/passkey/add/options"(c) {
    const user = signedIn(c);
    const { challenge, ttlMs } = newChallenge(c.sql, c.env, c.now, "add", user.user_id, user.display_name);
    const exclude = ways(c.sql, user.user_id)
      .filter((way) => way.kind === "passkey")
      .map((way) => way.id);
    const options = creationOptions(relyingParty(c.env), challenge, { id: user.user_id, handle: user.handle, displayName: user.display_name }, exclude, ttlMs);
    return { body: { options } };
  },

  async "POST /api/auth/passkey/add/finish"(c) {
    signedIn(c);
    const { challenge, passkey } = await registeredPasskey(c, "add");
    const user = signedIn(c);
    if (challenge.user_id !== user.user_id) throw new Refused("wrong-challenge");
    insertPasskey(c.sql, user.user_id, passkey, c.now);
    return { body: { account: accountView(c.sql, user) } };
  },

  async "POST /api/auth/passkey/sign-in/options"(c) {
    const { challenge, ttlMs } = newChallenge(c.sql, c.env, c.now, "sign-in", "", "");
    return { body: { options: requestOptions(relyingParty(c.env), challenge, ttlMs) } };
  },

  async "POST /api/auth/passkey/sign-in/finish"(c) {
    const id = credentialId(c.body);
    const clientDataJSON = bytesField(c.body, "clientDataJSON");
    takeChallenge(c.sql, clientDataJSON, "webauthn.get", "sign-in", c.env, c.now);
    const row = c.sql.exec<PasskeyRow>(`SELECT * FROM passkeys WHERE credential_id = ?`, id).toArray()[0];
    if (!row) throw new Refused("unknown-passkey", 401);
    if (typeof c.body.userHandle === "string" && new TextDecoder().decode(bytesField(c.body, "userHandle")) !== row.user_id) throw new Refused("wrong-user", 401);
    const response = { clientDataJSON, authenticatorData: bytesField(c.body, "authenticatorData"), signature: bytesField(c.body, "signature") };
    const signCount = await verifyAssertion(relyingParty(c.env), { publicKey: new Uint8Array(row.public_key), signCount: row.sign_count }, response);
    c.sql.exec(`UPDATE passkeys SET sign_count = max(sign_count, ?), last_used_at = ? WHERE credential_id = ?`, signCount, c.now, id);
    const user = userById(c.sql, row.user_id);
    return { body: { account: accountView(c.sql, user) }, signIn: user };
  },

  async "GET /api/me"(c) {
    return { body: { account: accountView(c.sql, signedIn(c)) } };
  },

  async "POST /api/me/delete"(c) {
    return deleteAccount(c);
  },

  async "POST /api/me/remove-passkey"(c) {
    return removeWay(c, "passkey");
  },

  async "POST /api/me/remove-google"(c) {
    return removeWay(c, "google");
  },

  async "POST /api/me/remove-password"(c) {
    return removeWay(c, "password");
  },

  async "GET /api/auth/config"(c) {
    return { body: { google: googleClient(c.env) !== null, password: hasPepper(c.env), ...(previewOpen(c.env) ? { previewOpen: true } : {}) } };
  },

  async "POST /api/preview-enter"(c) {
    if (!previewOpen(c.env)) throw new Refused("not-found", 404);
    const current = currentUser(c.sql, c.session);
    if (current) return { body: { account: accountView(c.sql, current) } };
    const user = insertUser(c, ulid(c.now), PREVIEW_NAME, previewHandle(c.sql, c.now));
    return { body: { account: accountView(c.sql, user) }, signIn: user };
  },

  async "POST /api/auth/google/start"(c) {
    const { client, secret } = requireGoogle(c.env);
    const link = c.body.intent === "link";
    const user = link ? signedIn(c) : null;
    const name = !link && c.body.name !== undefined ? displayName(c.body.name) : "";
    const { challenge: state, ttlMs } = newChallenge(c.sql, c.env, c.now, link ? "google-link" : "google", user?.user_id ?? "", name);
    return { body: { url: await authorizeUrl(client, secret, state) }, cookies: [googleCookie(state, ttlMs)] };
  },

  async "GET /api/auth/google/callback"(c) {
    const params = new URL(c.request.url).searchParams;
    const state = params.get("state") ?? "";
    try {
      requireGoogle(c.env);
      if (!state || !sameText(state, cookieValue(c.request.headers.get("Cookie"), GOOGLE_COOKIE))) throw new Refused("wrong-state");
      const flow = c.sql.exec<ChallengeRow>(`DELETE FROM challenges WHERE challenge = ? RETURNING purpose, user_id, display_name, expires_at`, state).toArray()[0];
      if (!flow || (flow.purpose !== "google" && flow.purpose !== "google-link")) throw new Refused("wrong-state");
      if (flow.expires_at <= c.now) throw new Refused("challenge-expired");
      if (params.has("error")) throw new Refused("google-cancelled");
      return { ...(await finishGoogle(c, flow, state, params.get("code") ?? "")), cookies: [CLEARED_GOOGLE_COOKIE] };
    } catch (error) {
      if (error instanceof Refused) return { googleReturn: error.reason, cookies: [CLEARED_GOOGLE_COOKIE] };
      throw error;
    }
  },

  async "POST /api/auth/password/salt"(c) {
    const secrets = await passwordSecrets(c.env);
    const handle = normalizeHandle(c.body.handle);
    const madeUp = await madeUpSalt(secrets, handle);
    const stored = c.sql.exec<{ salt: string }>(`SELECT p.salt FROM passwords p JOIN users u ON u.user_id = p.user_id WHERE u.handle = ?`, handle).toArray()[0];
    return { body: { salt: stored?.salt ?? madeUp } };
  },

  async "POST /api/auth/password/create"(c) {
    const secrets = await passwordSecrets(c.env);
    const name = displayName(c.body.name);
    const handle = pickedHandle(c.body.handle);
    const password = await passwordFields(c, secrets);
    const userId = ulid(c.now);
    const user = c.storage.transactionSync(() => {
      if (c.sql.exec(`SELECT 1 FROM users WHERE handle = ?`, handle).toArray().length || heldHandle(c.sql, handle, c.now)) throw new Refused("handle-taken", 409);
      const made = insertUser(c, userId, name, handle);
      storePassword(c, userId, password);
      return made;
    });
    return { body: { account: accountView(c.sql, user) }, signIn: user };
  },

  async "POST /api/auth/password/sign-in"(c) {
    const secrets = await passwordSecrets(c.env);
    const handle = normalizeHandle(c.body.handle);
    const mac = await keyMac(secrets, bytesField(c.body, "key", KEY_BYTES));
    const counters = await passwordCounters(c, secrets, handle);
    // The address counter runs first. The @name's wait never blocks the right password, so wrong tries by someone
    // else cannot lock the owner out; a wrong try during that wait is refused `wait` and still counts.
    const addressWait = longestWait(c, counters.all.filter((counter) => counter !== counters.name));
    if (addressWait > 0) throw new Refused("wait", 429, { waitMs: addressWait });
    const found = c.sql.exec<User & { key_mac: string }>(`SELECT u.*, p.key_mac FROM users u JOIN passwords p ON p.user_id = u.user_id WHERE u.handle = ?`, handle).toArray()[0];
    if (!found || !sameText(found.key_mac, mac)) {
      const waiting = longestWait(c, [counters.name]);
      const started = recordMiss(c, secrets, counters.all);
      if (waiting > 0) throw new Refused("wait", 429, { waitMs: started });
      throw new Refused("wrong-password", 401, started > 0 ? { waitMs: started } : {});
    }
    c.sql.exec(`DELETE FROM password_misses WHERE counter = ?`, counters.name.key);
    const { key_mac: _, ...user } = found;
    return { body: { account: accountView(c.sql, user) }, signIn: user };
  },

  async "POST /api/me/password"(c) {
    signedIn(c);
    const secrets = await passwordSecrets(c.env);
    const password = await passwordFields(c, secrets);
    const proof = await readProof(c);
    // One transaction checks the proof, stores the password and bumps `session_version`, so no request runs between them.
    const outcome = c.storage.transactionSync(() => {
      const user = signedIn(c);
      const problem = proofProblem(c, user, proof);
      if (problem) return problem;
      storePassword(c, user.user_id, password);
      queueVersionClose(c, user);
      return user.user_id;
    });
    if (outcome === "wrong-password" || outcome === "reauth-needed") refuseProof(c, outcome, proof);
    await closeRooms(c.storage, c.env);
    const fresh = userById(c.sql, outcome);
    return { body: { account: accountView(c.sql, fresh) }, signIn: fresh };
  },

  async "POST /api/auth/sign-out"(c) {
    const user = currentUser(c.sql, c.session);
    if (user && c.session) {
      // Ends this one session on the server: every copy of its cookie, renewed or not, is signed out, and its room
      // sockets close. The account's other phones stay signed in (Sign out everywhere is the route below).
      c.storage.transactionSync(() => {
        c.sql.exec(`DELETE FROM revoked_sessions WHERE until <= ?`, c.now);
        c.sql.exec(`INSERT OR IGNORE INTO revoked_sessions (user_id, sid, until) VALUES (?, ?, ?)`, user.user_id, sessionKey(c.session!), c.now + REVOKED_KEEP_MS);
        c.sql.exec(
          `INSERT INTO room_closes (user_id, room_id, version, sid) SELECT user_id, room_id, ?, ? FROM open_rooms WHERE user_id = ?
           ON CONFLICT (user_id, room_id) DO NOTHING`,
          user.session_version,
          sessionKey(c.session!),
          user.user_id,
        );
      });
      await closeRooms(c.storage, c.env);
    }
    return { body: { ok: true }, signOut: true };
  },

  async "POST /api/auth/sign-out-everywhere"(c) {
    await bumpSession(c);
    return { body: { ok: true }, signOut: true };
  },
};

/**
 * Lets a socket into a room only under the user's current, unrevoked session, and remembers the room so Sign out and
 * Sign out everywhere can close it. `sid` is the session's `sessionKey`; "" (a caller from before session ids) skips the revoked check.
 */
export function authorizeRoom(sql: SqlStorage, userId: string, version: number, roomId: string, sid = ""): boolean {
  if (userById(sql, userId)?.session_version !== version) return false;
  if (sid && sql.exec(`SELECT 1 FROM revoked_sessions WHERE user_id = ? AND sid = ?`, userId, sid).toArray().length > 0) return false;
  sql.exec(`INSERT OR IGNORE INTO open_rooms (user_id, room_id) VALUES (?, ?)`, userId, roomId);
  return true;
}

/** Tells each room to close sockets from older sessions, or from the one signed-out session (`sid`). Rooms that fail stay queued, and the alarm retries them. */
export async function closeRooms(storage: DurableObjectStorage, env: Env) {
  const pending = storage.sql.exec<{ user_id: string; room_id: string; version: number; sid: string }>(`SELECT * FROM room_closes`).toArray();
  if (pending.length === 0) return;
  await storage.setAlarm(Date.now() + ROOM_CLOSE_RETRY_MS);
  const results = await Promise.allSettled(
    pending.map((row) => (row.sid ? env.ROOM.getByName(row.room_id).closeSession(row.user_id, row.sid) : env.ROOM.getByName(row.room_id).closeUser(row.user_id, row.version))),
  );
  pending.forEach((row, index) => {
    if (results[index].status === "fulfilled") storage.sql.exec(`DELETE FROM room_closes WHERE user_id = ? AND room_id = ? AND version = ?`, row.user_id, row.room_id, row.version);
  });
}
