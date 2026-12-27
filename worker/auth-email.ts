import { normalizeEmail } from "../src/email";
import {
  addressCounter,
  counterKey,
  keyMac,
  longestWait,
  passwordSecrets,
  proofProblem,
  readProof,
  recordMiss,
  refuseProof,
  sameText,
  type PasswordSecrets,
} from "./auth-password";
import { heldHandle } from "./account-delete";
import { randomBytes, sha256, toBase64Url, utf8 } from "./bytes";
import {
  accountView,
  closeRooms,
  displayName,
  freeHandle,
  insertUser,
  passwordFields,
  pickedHandle,
  queueVersionClose,
  storePassword,
  ulid,
} from "./directory-account";
import { signedIn, userById, type Context, type Route } from "./directory-http";
import type { Env } from "./index";
import { confirmMail, haveAccountMail, mailer, resetMail } from "./mail";
import { Refused } from "./refused";

/** `account_emails` is with the other account tables in worker/directory-account.ts, whose sign-in reads it. */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS email_codes (
    ticket_hash TEXT PRIMARY KEY,
    purpose TEXT NOT NULL,
    email TEXT NOT NULL,
    user_id TEXT NOT NULL,
    code_mac TEXT NOT NULL,
    payload TEXT NOT NULL,
    misses INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS email_codes_by_email ON email_codes (email)`,
  `CREATE INDEX IF NOT EXISTS email_codes_by_expiry ON email_codes (expires_at)`,
  `CREATE TABLE IF NOT EXISTS mail_sends (
    counter TEXT NOT NULL,
    at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS mail_sends_by_counter ON mail_sends (counter, at)`,
  `CREATE INDEX IF NOT EXISTS mail_sends_by_time ON mail_sends (at)`,
];

export function createEmailTables(sql: SqlStorage) {
  for (const statement of SCHEMA) sql.exec(statement);
}

type Purpose = "sign-up" | "attach" | "reset";
type CodeRow = { email: string; user_id: string; code_mac: string; payload: string; misses: number; expires_at: number };
/** A sign-up waiting for its code. The password is already the MAC the `passwords` table keeps. */
type PendingSignUp = { name: string; handle: string; salt: string; keyMac: string };

const MINUTE_MS = 60 * 1000;
const DAY_MINUTES = 24 * 60;
const CODE_MINUTES = 15;
const CODE_TRIES = 5;
/** For a code that confirms an address: sign-up, and adding one to an account. */
const CONFIRM_DIGITS = 6;
/** Longer, because guessing a reset code takes over an account. */
const RESET_DIGITS = 8;
const TICKET_BYTES = 32;

/** `EMAIL_MINUTE_MS` shortens a minute for checks. It is never set in worker/wrangler.jsonc. */
const minuteOf = (env: Env) => Number(env.EMAIL_MINUTE_MS) || MINUTE_MS;

/** At most `sends` requests for mail in any `minutes`. */
type MailLimit = { sends: number; minutes: number };
export const EMAIL_LIMITS: readonly MailLimit[] = [
  { sends: 1, minutes: 1 },
  { sends: 5, minutes: 60 },
  { sends: 10, minutes: DAY_MINUTES },
];
export const NETWORK_LIMITS: readonly MailLimit[] = [{ sends: 20, minutes: 60 }];

/** How long until one counter may ask for mail again: 0 now, else until enough of its earlier requests (`times`, any order) leave each full window. */
export function mailWait(times: readonly number[], limits: readonly MailLimit[], now: number, minute = MINUTE_MS): number {
  const newestFirst = [...times].sort((a, b) => b - a);
  return Math.max(0, ...limits.map(({ sends, minutes }) => (newestFirst.length < sends ? 0 : newestFirst[sends - 1] + minutes * minute - now)));
}

/** A code of `digits` decimal digits, each equally likely: draws that would favour the low codes are thrown away. */
export function drawCode(digits: number): string {
  const codes = 10 ** digits;
  const usable = Math.floor(2 ** 32 / codes) * codes;
  for (;;) {
    const draw = new DataView(randomBytes(4).buffer).getUint32(0);
    if (draw < usable) return String(draw % codes).padStart(digits, "0");
  }
}

const ticketHash = async (ticket: string) => toBase64Url(await sha256(utf8(ticket)));

/** What is stored for a code. The ticket is part of it, so a code works only with the ticket of the request that made it. */
const codeMac = (secrets: PasswordSecrets, purpose: Purpose, hash: string, code: string) =>
  keyMac(secrets, utf8(`email-code:${purpose}:${hash}:${code}`));

async function newTicket(secrets: PasswordSecrets, purpose: Purpose, digits: number) {
  const ticket = toBase64Url(randomBytes(TICKET_BYTES));
  const hash = await ticketHash(ticket);
  const code = drawCode(digits);
  return { ticket, hash, code, mac: await codeMac(secrets, purpose, hash, code) };
}

async function requireMail(env: Env) {
  const send = mailer(env);
  if (!send || !env.MAIL_FROM) throw new Refused("not-configured", 503);
  return { send, from: env.MAIL_FROM, secrets: await passwordSecrets(env) };
}

type SendCounter = { key: string; limits: readonly MailLimit[] };

/** The counters one request for mail is held to: the typed address, and the network address when Cloudflare gives one. */
async function sendCounters(c: Context, secrets: PasswordSecrets, email: string): Promise<SendCounter[]> {
  const address = c.request.headers.get("CF-Connecting-IP");
  const byEmail = { key: await counterKey(secrets, "mail", email), limits: EMAIL_LIMITS };
  return address ? [byEmail, { key: await counterKey(secrets, "mail-address", address), limits: NETWORK_LIMITS }] : [byEmail];
}

/**
 * Refuses `wait` when a counter is full, else counts this request. It never looks at whether the address has an account,
 * so its answer cannot tell. A refused request is not counted, so the wait it names is the wait.
 */
function countSend(c: Context, counters: SendCounter[]) {
  const minute = minuteOf(c.env);
  c.sql.exec(`DELETE FROM mail_sends WHERE at <= ?`, c.now - DAY_MINUTES * minute);
  const waits = counters.map(({ key, limits }) => {
    const times = c.sql
      .exec<{ at: number }>(`SELECT at FROM mail_sends WHERE counter = ?`, key)
      .toArray()
      .map((row) => row.at);
    return mailWait(times, limits, c.now, minute);
  });
  const waitMs = Math.max(...waits);
  if (waitMs > 0) throw new Refused("wait", 429, { waitMs });
  for (const { key } of counters) c.sql.exec(`INSERT INTO mail_sends (counter, at) VALUES (?, ?)`, key, c.now);
}

const emailTaken = (sql: SqlStorage, email: string) => sql.exec(`SELECT 1 FROM account_emails WHERE email = ?`, email).toArray().length > 0;

function storeCode(c: Context, made: { hash: string; mac: string }, purpose: Purpose, email: string, userId: string, payload: string) {
  c.sql.exec(`DELETE FROM email_codes WHERE expires_at <= ?`, c.now);
  c.sql.exec(
    `INSERT INTO email_codes (ticket_hash, purpose, email, user_id, code_mac, payload, misses, expires_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
    made.hash,
    purpose,
    email,
    userId,
    made.mac,
    payload,
    c.now + CODE_MINUTES * minuteOf(c.env),
  );
}

/** The code waiting under this ticket, if it has not run out. */
const waitingCode = (c: Context, purpose: Purpose, hash: string): CodeRow | undefined =>
  c.sql.exec<CodeRow>(`SELECT * FROM email_codes WHERE ticket_hash = ? AND purpose = ? AND expires_at > ?`, hash, purpose, c.now).toArray()[0];

/**
 * Uses up the code this ticket was mailed, with every other code for that address and purpose. Null when the ticket or
 * the code is wrong or has run out; a wrong code is counted, and the fifth ends the ticket. Call inside a transaction
 * that returns, not throws, on null, so the count is kept.
 */
function takeCode(c: Context, purpose: Purpose, hash: string, mac: string): CodeRow | null {
  const row = waitingCode(c, purpose, hash);
  if (!row) return null;
  if (!sameText(row.code_mac, mac)) {
    if (row.misses + 1 >= CODE_TRIES) c.sql.exec(`DELETE FROM email_codes WHERE ticket_hash = ?`, hash);
    else c.sql.exec(`UPDATE email_codes SET misses = misses + 1 WHERE ticket_hash = ?`, hash);
    return null;
  }
  c.sql.exec(`DELETE FROM email_codes WHERE email = ? AND purpose = ?`, row.email, purpose);
  return row;
}

const textField = (value: unknown) => (typeof value === "string" ? value : "");

/** The ticket and code a phone sent, as stored, and the caller's network counter. Read before `spendCode`, since the hashes are async. */
async function typedCode(c: Context, secrets: PasswordSecrets, purpose: Purpose) {
  const hash = await ticketHash(textField(c.body.ticket));
  const mac = await codeMac(secrets, purpose, hash, textField(c.body.code).replace(/\s/g, ""));
  return { secrets, purpose, hash, mac, network: await addressCounter(c, secrets) };
}

/**
 * Takes the typed code and runs `use` on its row, all in one transaction. Whatever fails, `use` returning null too, is
 * the one word `wrong-code` and a miss for the caller's network address, which waits after 30.
 */
function spendCode<T>(c: Context, typed: Awaited<ReturnType<typeof typedCode>>, use: (row: CodeRow) => T | null): T {
  const waitMs = longestWait(c, typed.network);
  if (waitMs > 0) throw new Refused("wait", 429, { waitMs });
  const done = c.storage.transactionSync(() => {
    const row = takeCode(c, typed.purpose, typed.hash, typed.mac);
    return row && use(row);
  });
  if (done === null) {
    recordMiss(c, typed.secrets, typed.network);
    throw new Refused("wrong-code", 401);
  }
  return done;
}

/** Ends every code waiting for this account, so none mailed before a reset or an address change can be used after it. */
const dropCodes = (sql: SqlStorage, userId: string) => sql.exec(`DELETE FROM email_codes WHERE user_id = ?`, userId);

export const EMAIL_ROUTES: Record<string, Route> = {
  /** Mails a code and keeps the sign-up until it is typed. An address already on an account gets a notice instead, and the same reply. */
  async "POST /api/auth/email/sign-up"(c) {
    const { send, from, secrets } = await requireMail(c.env);
    const name = displayName(c.body.name);
    const handle = pickedHandle(c.body.handle);
    const email = normalizeEmail(c.body.email);
    if (!email) throw new Refused("bad-email");
    const password = await passwordFields(c, secrets);
    const counters = await sendCounters(c, secrets, email);
    const made = await newTicket(secrets, "sign-up", CONFIRM_DIGITS);
    const taken = c.storage.transactionSync(() => {
      if (c.sql.exec(`SELECT 1 FROM users WHERE handle = ?`, handle).toArray().length || heldHandle(c.sql, handle, c.now))
        throw new Refused("handle-taken", 409);
      countSend(c, counters);
      if (emailTaken(c.sql, email)) return true;
      const pending: PendingSignUp = { name, handle, salt: password.salt, keyMac: password.mac };
      storeCode(c, made, "sign-up", email, "", JSON.stringify(pending));
      return false;
    });
    // Not awaited: the reply must not take longer for one address than another, and a slow mail service must not hold it up.
    void send(taken ? haveAccountMail(from, email) : confirmMail(from, email, made.code));
    return { body: { ticket: made.ticket } };
  },

  /** Makes the account once the mailed code is typed, and signs in. Every failure is the one word `wrong-code`. */
  async "POST /api/auth/email/confirm"(c) {
    const { secrets } = await requireMail(c.env);
    const user = spendCode(c, await typedCode(c, secrets, "sign-up"), (row) => {
      if (emailTaken(c.sql, row.email)) return null;
      const pending = JSON.parse(row.payload) as PendingSignUp;
      // Someone may have taken the @name while the code was in the mail; then the account gets the next free numbered one.
      const made = insertUser(c, ulid(c.now), pending.name, freeHandle(c.sql, pending.handle, c.now));
      storePassword(c, made.user_id, { salt: pending.salt, mac: pending.keyMac });
      c.sql.exec(`INSERT INTO account_emails (user_id, email, verified_at) VALUES (?, ?, ?)`, made.user_id, row.email, c.now);
      return made;
    });
    return { body: { account: accountView(c.sql, user) }, signIn: user };
  },

  /** Mails a reset code to an address on an account. An address on none gets no mail, and the same reply. */
  async "POST /api/auth/email/forgot"(c) {
    const { send, from, secrets } = await requireMail(c.env);
    const email = normalizeEmail(c.body.email);
    if (!email) throw new Refused("bad-email");
    const counters = await sendCounters(c, secrets, email);
    const made = await newTicket(secrets, "reset", RESET_DIGITS);
    const known = c.storage.transactionSync(() => {
      countSend(c, counters);
      const owner = c.sql.exec<{ user_id: string }>(`SELECT user_id FROM account_emails WHERE email = ?`, email).toArray()[0];
      if (owner) storeCode(c, made, "reset", email, owner.user_id, "");
      return owner !== undefined;
    });
    // Not awaited, as for a sign-up.
    if (known) void send(resetMail(from, email, made.code));
    return { body: { ticket: made.ticket } };
  },

  /** Sets a new password with a mailed reset code, signs every other phone out and this one in. An account with no password gains one. */
  async "POST /api/auth/email/reset"(c) {
    const { secrets } = await requireMail(c.env);
    const password = await passwordFields(c, secrets);
    const typed = await typedCode(c, secrets, "reset");
    // Read again by `spendCode`. Here it only names the account's wait counters, which are made for an unknown ticket too, so both take as long.
    const asked = waitingCode(c, "reset", typed.hash);
    const names = [(asked && userById(c.sql, asked.user_id)?.handle) ?? "", asked?.email ?? ""];
    const waits = await Promise.all(names.map((name) => counterKey(secrets, "name", name)));
    const user = spendCode(c, typed, (row) => {
      const owner = userById(c.sql, row.user_id);
      storePassword(c, owner.user_id, password);
      dropCodes(c.sql, owner.user_id);
      for (const counter of waits) c.sql.exec(`DELETE FROM password_misses WHERE counter = ?`, counter);
      return { ...owner, session_version: queueVersionClose(c, owner) };
    });
    await closeRooms(c.storage, c.env);
    return { body: { account: accountView(c.sql, user) }, signIn: user };
  },

  /**
   * Mails a code to an address the signed-in account wants to add or change to. It takes the proof a password change
   * takes, because an address can reset the password. An address already on an account gets a notice, and the same reply.
   */
  async "POST /api/me/email"(c) {
    signedIn(c);
    const { send, from, secrets } = await requireMail(c.env);
    const email = normalizeEmail(c.body.email);
    if (!email) throw new Refused("bad-email");
    const counters = await sendCounters(c, secrets, email);
    const made = await newTicket(secrets, "attach", CONFIRM_DIGITS);
    const proof = await readProof(c);
    const outcome = c.storage.transactionSync(() => {
      const user = signedIn(c);
      const problem = proofProblem(c, user, proof);
      if (problem) return problem;
      countSend(c, counters);
      if (emailTaken(c.sql, email)) return "taken";
      storeCode(c, made, "attach", email, user.user_id, "");
      return "free";
    });
    if (outcome === "wrong-password" || outcome === "reauth-needed") refuseProof(c, outcome, proof);
    // Not awaited, as for a sign-up.
    void send(outcome === "taken" ? haveAccountMail(from, email) : confirmMail(from, email, made.code));
    return { body: { ticket: made.ticket } };
  },

  /** Puts the confirmed address on the account, in place of any earlier one. Only the account that asked can use the code. */
  async "POST /api/me/email/confirm"(c) {
    signedIn(c);
    const { secrets } = await requireMail(c.env);
    const typed = await typedCode(c, secrets, "attach");
    const user = signedIn(c);
    spendCode(c, typed, (row) => {
      if (row.user_id !== user.user_id || emailTaken(c.sql, row.email)) return null;
      dropCodes(c.sql, user.user_id);
      c.sql.exec(
        `INSERT INTO account_emails (user_id, email, verified_at) VALUES (?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET email = excluded.email, verified_at = excluded.verified_at`,
        user.user_id,
        row.email,
        c.now,
      );
      return row;
    });
    return { body: { account: accountView(c.sql, user) } };
  },
};
