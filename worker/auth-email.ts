import { normalizeEmail } from "../src/email";
import { addressCounter, counterKey, keyMac, longestWait, passwordSecrets, recordMiss, sameText, type PasswordSecrets } from "./auth-password";
import { heldHandle } from "./account-delete";
import { randomBytes, sha256, toBase64Url, utf8 } from "./bytes";
import { accountView, displayName, freeHandle, insertUser, passwordFields, pickedHandle, storePassword, ulid } from "./directory-account";
import type { Context, Route } from "./directory-http";
import type { Env } from "./index";
import { confirmMail, haveAccountMail, mailer } from "./mail";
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
const SIGN_UP_DIGITS = 6;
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

/**
 * Uses up the code this ticket was mailed, with every other code for that address and purpose. Null when the ticket or
 * the code is wrong or has run out; a wrong code is counted, and the fifth ends the ticket. Call inside a transaction
 * that returns, not throws, on null, so the count is kept.
 */
function takeCode(c: Context, purpose: Purpose, hash: string, mac: string): CodeRow | null {
  const row = c.sql
    .exec<CodeRow>(`SELECT * FROM email_codes WHERE ticket_hash = ? AND purpose = ? AND expires_at > ?`, hash, purpose, c.now)
    .toArray()[0];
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
    const made = await newTicket(secrets, "sign-up", SIGN_UP_DIGITS);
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
    const hash = await ticketHash(textField(c.body.ticket));
    const mac = await codeMac(secrets, "sign-up", hash, textField(c.body.code).replace(/\s/g, ""));
    const network = await addressCounter(c, secrets);
    const waitMs = longestWait(c, network);
    if (waitMs > 0) throw new Refused("wait", 429, { waitMs });
    const user = c.storage.transactionSync(() => {
      const row = takeCode(c, "sign-up", hash, mac);
      if (!row || emailTaken(c.sql, row.email)) return null;
      const pending = JSON.parse(row.payload) as PendingSignUp;
      // Someone may have taken the @name while the code was in the mail; then the account gets the next free numbered one.
      const made = insertUser(c, ulid(c.now), pending.name, freeHandle(c.sql, pending.handle, c.now));
      storePassword(c, made.user_id, { salt: pending.salt, mac: pending.keyMac });
      c.sql.exec(`INSERT INTO account_emails (user_id, email, verified_at) VALUES (?, ?, ?)`, made.user_id, row.email, c.now);
      return made;
    });
    if (!user) {
      recordMiss(c, secrets, network);
      throw new Refused("wrong-code", 401);
    }
    return { body: { account: accountView(c.sql, user) }, signIn: user };
  },
};
