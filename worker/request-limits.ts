import { toBase64Url, utf8 } from "./bytes";
import type { Context } from "./directory-http";
import { Refused } from "./refused";
import { hmacKey } from "./session";

const MINUTE_MS = 60 * 1000;

/** At most `most` uses of one counter in a window that starts at its first use and lasts `minutes`. */
type Limit = { most: number; minutes: number };

/** Room for a whole band, or a class, signing up and in on one Wi-Fi, and for a full venue scanning the setlist code and waiting for the start. */
const NETWORK_LIMITS = {
  "new-account": { most: 40, minutes: 60 },
  "sign-in-start": { most: 120, minutes: 10 },
  "password-salt": { most: 60, minutes: 10 },
  "setlist-join": { most: 120, minutes: 10 },
  "setlist-look": { most: 2400, minutes: 10 },
} as const satisfies Record<string, Limit>;

/** Wrong passwords one typed name takes in a day from phones it has not signed in on, and one known phone takes by itself. */
const DAILY_MISSES: Limit = { most: 100, minutes: 24 * 60 };

/** Joins through one setlist code, from every network together. */
const SETLIST_CODE_JOINS: Limit = { most: 240, minutes: 10 };

/** One row per counter, cleared once its window ends. */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS request_counts (
    counter TEXT PRIMARY KEY,
    used INTEGER NOT NULL,
    until INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS request_counts_by_until ON request_counts (until)`,
];

export function createLimitTables(sql: SqlStorage) {
  for (const statement of SCHEMA) sql.exec(statement);
}

/** The eight 16-bit groups of an IPv6 address in any spelling, or null when it is not one. */
function ipv6Groups(address: string): number[] | null {
  const hex = address.replace(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/, (_, a, b, c, d) => `${((+a << 8) | +b).toString(16)}:${((+c << 8) | +d).toString(16)}`);
  const halves = hex.split("::");
  if (halves.length > 2) return null;
  const [left, right] = halves.map((half) => (half ? half.split(":") : []));
  const groups = right ? [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
  return groups.length === 8 && groups.every((group) => /^[0-9a-f]{1,4}$/.test(group)) ? groups.map((group) => parseInt(group, 16)) : null;
}

/** What one connection is counted under: an IPv4 address as it is, and an IPv6 address by its /64, however either is spelled. */
export function networkOf(address: string): string {
  const text = address.trim().toLowerCase();
  const groups = text.includes(":") ? ipv6Groups(text) : null;
  if (!groups) return text;
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) return [groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255].join(".");
  return `${groups.slice(0, 4).map((group) => group.toString(16)).join(":")}::/64`;
}

/** The caller's network, or null when Cloudflare names none, so callers with no address never share one counter. */
export function callerNetwork(c: Context): string | null {
  const address = c.request.headers.get("CF-Connecting-IP");
  return address ? networkOf(address) : null;
}

/** Cloudflare never names loopback as a caller. Only a local dev server does, for every phone at once. */
const LOOPBACK: ReadonlySet<string> = new Set([networkOf("127.0.0.1"), networkOf("::1")]);

export type RequestCounter = { key: string; most: number; windowMs: number };

/** The stored key is a one-way code, so no network address or typed name is kept as written. */
async function counter(c: Context, name: string, { most, minutes }: Limit): Promise<RequestCounter> {
  const mac = await crypto.subtle.sign("HMAC", await hmacKey(c.env.SESSION_SECRET), utf8(`limit:${name}`));
  return { key: toBase64Url(new Uint8Array(mac)), most, windowMs: minutes * (Number(c.env.PASSWORD_MINUTE_MS) || MINUTE_MS) };
}

export async function networkCounter(c: Context, kind: keyof typeof NETWORK_LIMITS): Promise<RequestCounter | null> {
  const network = callerNetwork(c);
  return network === null || LOOPBACK.has(network) ? null : counter(c, `${kind}:${network}`, NETWORK_LIMITS[kind]);
}

/** The day's wrong passwords for `who`: a typed name, or one phone the account has signed in on. */
export const dailyMisses = (c: Context, who: string) => counter(c, `daily-misses:${who}`, DAILY_MISSES);

export const setlistCodeJoins = (c: Context, codeId: string) => counter(c, `setlist-code:${codeId}`, SETLIST_CODE_JOINS);

/** How long until a full counter opens again. 0 while it has room. */
export function fullFor(c: Context, { key, most }: RequestCounter): number {
  const row = c.sql.exec<{ used: number; until: number }>(`SELECT used, until FROM request_counts WHERE counter = ? AND until > ?`, key, c.now).toArray()[0];
  return row && row.used >= most ? row.until - c.now : 0;
}

export function countUse(c: Context, { key, windowMs }: RequestCounter) {
  c.sql.exec(`DELETE FROM request_counts WHERE until <= ?`, c.now);
  c.sql.exec(`INSERT INTO request_counts (counter, used, until) VALUES (?, 1, ?) ON CONFLICT (counter) DO UPDATE SET used = used + 1`, key, c.now + windowMs);
}

/** Refuses `too-many` (429) when the network's counter is full. */
export function requireRoom(c: Context, network: RequestCounter | null) {
  const waitMs = network ? fullFor(c, network) : 0;
  if (waitMs > 0) throw new Refused("too-many", 429, { waitMs });
}

/** Counts one use, or refuses it as `requireRoom` does. Call in the same synchronous segment as the write it limits. */
export function takeRoom(c: Context, network: RequestCounter | null) {
  requireRoom(c, network);
  if (network) countUse(c, network);
}
