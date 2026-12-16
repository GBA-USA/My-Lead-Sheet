/** Per-account and global caps for one minute. The Directory is the only writer: it runs the counters below on its own SQLite. */
export const ACCOUNT_CONNECTS = 60;
export const GLOBAL_CONNECTS = 600;
/** One account's backup syncs in a minute. Two phones editing one library send about 50 (check:setlist-builder). */
export const ACCOUNT_BACKUPS = 60;
/** Ten accounts at the account cap, which is what check:usage-limits fills before the next sync is refused. */
export const GLOBAL_BACKUPS = 600;
/** Opens and claims of one guest code in a minute, and of every guest code together (docs/PLAN-signin-guest.md 3.7). */
export const CODE_GUEST_CALLS = 30;
export const GLOBAL_GUEST_CALLS = 600;
export const MINUTE_MS = 60_000;
export const BUSY_CLOSE = 4429;
export const BUSY_RETRY_SECONDS = 30;
/** Today and the previous 30 UTC days. */
export const USAGE_KEEP_DAYS = 31;

export type TrafficKind = "connect" | "backup";

/** A third kind, counted per guest code id rather than per account, since a guest pass is opened before anyone is known. */
export const GUEST_KIND = "guest";

export interface WindowCounts {
  account: number;
  global: number;
}

export type Admit = { admit: true } | { admit: false; retryAfter: number };

export type Caps = Readonly<Record<TrafficKind, { account: number; global: number }>>;

const CAPS: Caps = {
  connect: { account: ACCOUNT_CONNECTS, global: GLOBAL_CONNECTS },
  backup: { account: ACCOUNT_BACKUPS, global: GLOBAL_BACKUPS },
};

const GUEST_CAP = { account: CODE_GUEST_CALLS, global: GLOBAL_GUEST_CALLS };

/**
 * The caps this Worker runs with. `ACCOUNT_BACKUPS_PER_MINUTE`, a whole number above zero, replaces one account's
 * backup cap: a check that plays many minutes of two phones on one account in seconds sets it. Anything else keeps
 * the defaults.
 */
export function capsFor(env: { ACCOUNT_BACKUPS_PER_MINUTE?: string }): Caps {
  const accountBackups = Number(env.ACCOUNT_BACKUPS_PER_MINUTE);
  if (!Number.isInteger(accountBackups) || accountBackups <= 0) return CAPS;
  return { ...CAPS, backup: { ...CAPS.backup, account: accountBackups } };
}

export const GLOBAL_SCOPE = "g";

export const accountScope = (userId: string) => `a:${userId}`;

export const codeScope = (codeId: string) => `c:${codeId}`;

export const minuteBucket = (now: number) => Math.floor(now / MINUTE_MS);

export const dayKey = (now: number) => new Date(now).toISOString().slice(0, 10);

/** The oldest UTC day that is still kept. */
export function oldestKeptDay(now: number): string {
  const day = new Date(now);
  day.setUTCDate(day.getUTCDate() - (USAGE_KEEP_DAYS - 1));
  return day.toISOString().slice(0, 10);
}

/** Admit one connect or backup sync, or refuse for the rest of this minute. */
export function decide(kind: TrafficKind, counts: WindowCounts, now: number, caps: Caps = CAPS): Admit {
  return underCap(caps[kind], counts, now);
}

/** Admit one more call under `cap` for this minute, or say how many seconds are left in it. */
function underCap(cap: { account: number; global: number }, counts: WindowCounts, now: number): Admit {
  if (counts.account >= cap.account || counts.global >= cap.global) {
    const retryAfter = Math.max(1, Math.ceil((minuteBucket(now) * MINUTE_MS + MINUTE_MS - now) / 1000));
    return { admit: false, retryAfter };
  }
  return { admit: true };
}

export function countOf(sql: SqlStorage, bucket: number, kind: string, scope: string): number {
  return sql.exec<{ n: number }>(`SELECT n FROM usage_minute WHERE bucket = ? AND kind = ? AND scope = ?`, bucket, kind, scope).toArray()[0]?.n ?? 0;
}

export function bump(sql: SqlStorage, bucket: number, kind: string, scope: string) {
  sql.exec(
    `INSERT INTO usage_minute (bucket, kind, scope, n) VALUES (?, ?, ?, 1) ON CONFLICT (bucket, kind, scope) DO UPDATE SET n = n + 1`,
    bucket,
    kind,
    scope,
  );
}

export function addDay(
  sql: SqlStorage,
  now: number,
  delta: { connects?: number; messages?: number; backups?: number; bytes?: number; busy?: number },
) {
  const day = dayKey(now);
  sql.exec(`INSERT INTO usage_day (day, connects, messages, backups, bytes, busy) VALUES (?, 0, 0, 0, 0, 0) ON CONFLICT (day) DO NOTHING`, day);
  sql.exec(
    `UPDATE usage_day SET connects = connects + ?, messages = messages + ?, backups = backups + ?, bytes = bytes + ?, busy = busy + ? WHERE day = ?`,
    delta.connects ?? 0,
    delta.messages ?? 0,
    delta.backups ?? 0,
    delta.bytes ?? 0,
    delta.busy ?? 0,
    day,
  );
  sql.exec(`DELETE FROM usage_day WHERE day < ?`, oldestKeptDay(now));
}

/**
 * Admit one `POST /api/guest/open` or `/api/guest/claim` for the guest code `codeId`, counted per code and for all codes
 * together, or refuse it for the rest of this minute with the existing busy reply.
 */
export function admitGuestCall(sql: SqlStorage, codeId: string, now: number): Admit {
  const bucket = minuteBucket(now);
  sql.exec(`DELETE FROM usage_minute WHERE bucket < ?`, bucket - 1);
  const decision = underCap(
    GUEST_CAP,
    { account: countOf(sql, bucket, GUEST_KIND, codeScope(codeId)), global: countOf(sql, bucket, GUEST_KIND, GLOBAL_SCOPE) },
    now,
  );
  if (!decision.admit) {
    addDay(sql, now, { busy: 1 });
    return decision;
  }
  bump(sql, bucket, GUEST_KIND, codeScope(codeId));
  bump(sql, bucket, GUEST_KIND, GLOBAL_SCOPE);
  return decision;
}
