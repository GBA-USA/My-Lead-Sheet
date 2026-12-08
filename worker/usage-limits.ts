/** Per-account and global caps for one minute. The Directory is the only writer. This file only decides. */
export const ACCOUNT_CONNECTS = 60;
export const GLOBAL_CONNECTS = 600;
/** One account's backup syncs in a minute. Two phones editing one library send about 50 (check:setlist-builder). */
export const ACCOUNT_BACKUPS = 60;
/** Ten accounts at the account cap, which is what check:usage-limits fills before the next sync is refused. */
export const GLOBAL_BACKUPS = 600;
export const MINUTE_MS = 60_000;
export const BUSY_CLOSE = 4429;
export const BUSY_RETRY_SECONDS = 30;
/** Today and the previous 30 UTC days. */
export const USAGE_KEEP_DAYS = 31;

export type TrafficKind = "connect" | "backup";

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
  const cap = caps[kind];
  if (counts.account >= cap.account || counts.global >= cap.global) {
    const retryAfter = Math.max(1, Math.ceil((minuteBucket(now) * MINUTE_MS + MINUTE_MS - now) / 1000));
    return { admit: false, retryAfter };
  }
  return { admit: true };
}
