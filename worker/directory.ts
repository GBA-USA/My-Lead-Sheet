import { DurableObject } from "cloudflare:workers";
import { codeLanding, CODE_ROUTES, createCodeTables, LANDING_PATH } from "./codes";
import { ACCOUNT_ROUTES, authorizeRoom, closeRooms, createAccountTables } from "./directory-account";
import { handleDirectoryRequest } from "./directory-http";
import { createFriendTables, FRIEND_ROUTES } from "./directory-friends";
import { CHAT_ROUTES, createInboxTables } from "./directory-inbox";
import type { Env } from "./index";
import { EXPORT_ROUTES } from "./room-export";
import { GIG_ROUTES } from "./room-gig";
import { createGuestIndex, GUEST_ROUTES } from "./room-guest";
import { LIBRARY_ROUTES } from "./room-library";
import { BAND_ROUTES, createBandIndex } from "./room-members";
import { NOTE_ROUTES } from "./room-notes";
import { accountScope, dayKey, decide, GLOBAL_SCOPE, minuteBucket, oldestKeptDay, type TrafficKind } from "./usage-limits";

const ROUTES = { ...ACCOUNT_ROUTES, ...CODE_ROUTES, ...FRIEND_ROUTES, ...BAND_ROUTES, ...LIBRARY_ROUTES, ...GIG_ROUTES, ...CHAT_ROUTES, ...EXPORT_ROUTES, ...NOTE_ROUTES, ...GUEST_ROUTES };

type DayRow = { day: string; connects: number; messages: number; backups: number; bytes: number; busy: number };
type Gate = { status: "ok" } | { status: "paused" } | { status: "busy"; retryAfter: number };

export class Directory extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    createAccountTables(ctx.storage.sql);
    createCodeTables(ctx.storage.sql);
    createFriendTables(ctx.storage.sql);
    createBandIndex(ctx.storage.sql);
    createInboxTables(ctx.storage.sql);
    createGuestIndex(ctx.storage.sql);
    createUsageTables(ctx.storage.sql);
  }

  fetch(request: Request): Promise<Response> {
    const landing = request.method === "GET" ? LANDING_PATH.exec(new URL(request.url).pathname)?.[1] : undefined;
    if (landing) return codeLanding(this.ctx.storage.sql, this.env, landing);
    return handleDirectoryRequest(request, this.ctx.storage, this.env, ROUTES);
  }

  authorizeRoom(userId: string, version: number, roomId: string): boolean {
    return authorizeRoom(this.ctx.storage.sql, userId, version, roomId);
  }

  alarm(): Promise<void> {
    return closeRooms(this.ctx.storage, this.env);
  }

  /** Admit a new socket or backup sync, or refuse it. An open socket is never closed here. */
  gate(userId: string, kind: TrafficKind, bytes: number): Gate {
    const now = Date.now();
    const sql = this.ctx.storage.sql;
    if (this.relayPaused()) {
      addDay(sql, now, { busy: 1 });
      return { status: "paused" };
    }
    const bucket = minuteBucket(now);
    sql.exec(`DELETE FROM usage_minute WHERE bucket < ?`, bucket - 1);
    const counts = { account: countOf(sql, bucket, kind, accountScope(userId)), global: countOf(sql, bucket, kind, GLOBAL_SCOPE) };
    const decision = decide(kind, counts, now);
    if (!decision.admit) {
      addDay(sql, now, { busy: 1 });
      return { status: "busy", retryAfter: decision.retryAfter };
    }
    bump(sql, bucket, kind, accountScope(userId));
    bump(sql, bucket, kind, GLOBAL_SCOPE);
    if (kind === "connect") addDay(sql, now, { connects: 1 });
    else addDay(sql, now, { backups: 1, bytes: Math.max(0, Math.floor(bytes)) });
    return { status: "ok" };
  }

  /** A room GET while paused or already at the connect cap. It does not consume a connect. */
  probe(userId: string): Gate {
    const now = Date.now();
    const sql = this.ctx.storage.sql;
    if (this.relayPaused()) {
      addDay(sql, now, { busy: 1 });
      return { status: "paused" };
    }
    const bucket = minuteBucket(now);
    const counts = { account: countOf(sql, bucket, "connect", accountScope(userId)), global: countOf(sql, bucket, "connect", GLOBAL_SCOPE) };
    const decision = decide("connect", counts, now);
    if (!decision.admit) {
      addDay(sql, now, { busy: 1 });
      return { status: "busy", retryAfter: decision.retryAfter };
    }
    return { status: "ok" };
  }

  /** One non-heartbeat socket message, counted after the room has handled it. */
  recordUsage(delta: { messages: number; bytes: number }) {
    addDay(this.ctx.storage.sql, Date.now(), { messages: delta.messages, bytes: Math.max(0, Math.floor(delta.bytes)) });
  }

  /** The admin pause flag. It does not delete any other row. */
  setPaused(paused: boolean) {
    this.ctx.storage.sql.exec(
      `INSERT INTO relay_switch (id, paused) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET paused = excluded.paused`,
      paused ? 1 : 0,
    );
  }

  usage(): { paused: boolean; days: DayRow[] } {
    const now = Date.now();
    const sql = this.ctx.storage.sql;
    sql.exec(`DELETE FROM usage_minute WHERE bucket < ?`, minuteBucket(now) - 1);
    sql.exec(`DELETE FROM usage_day WHERE day < ?`, oldestKeptDay(now));
    const days = sql.exec<DayRow>(`SELECT day, connects, messages, backups, bytes, busy FROM usage_day ORDER BY day DESC`).toArray();
    return { paused: this.relayPaused(), days };
  }

  private relayPaused(): boolean {
    if (this.env.RELAY_PAUSED === "1") return true;
    return this.ctx.storage.sql.exec<{ paused: number }>(`SELECT paused FROM relay_switch WHERE id = 1`).toArray()[0]?.paused === 1;
  }
}

function createUsageTables(sql: SqlStorage) {
  sql.exec(`CREATE TABLE IF NOT EXISTS usage_minute (bucket INTEGER NOT NULL, kind TEXT NOT NULL, scope TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (bucket, kind, scope))`);
  sql.exec(`CREATE TABLE IF NOT EXISTS usage_day (day TEXT PRIMARY KEY, connects INTEGER NOT NULL, messages INTEGER NOT NULL, backups INTEGER NOT NULL, bytes INTEGER NOT NULL, busy INTEGER NOT NULL)`);
  sql.exec(`CREATE TABLE IF NOT EXISTS relay_switch (id INTEGER PRIMARY KEY CHECK (id = 1), paused INTEGER NOT NULL)`);
}

function countOf(sql: SqlStorage, bucket: number, kind: string, scope: string): number {
  return sql.exec<{ n: number }>(`SELECT n FROM usage_minute WHERE bucket = ? AND kind = ? AND scope = ?`, bucket, kind, scope).toArray()[0]?.n ?? 0;
}

function bump(sql: SqlStorage, bucket: number, kind: string, scope: string) {
  sql.exec(
    `INSERT INTO usage_minute (bucket, kind, scope, n) VALUES (?, ?, ?, 1) ON CONFLICT (bucket, kind, scope) DO UPDATE SET n = n + 1`,
    bucket,
    kind,
    scope,
  );
}

function addDay(sql: SqlStorage, now: number, delta: { connects?: number; messages?: number; backups?: number; bytes?: number; busy?: number }) {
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
