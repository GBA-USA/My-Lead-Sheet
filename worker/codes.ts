import { CODE_KINDS, CODE_REFUSED, CODE_SCREEN, readPayload, signedText, type CodeFields, type CodeKind } from "../src/code-link";
import { APP_NAME } from "../src/data-kinds";
import { fromBase64Url, randomBytes, toBase64Url, utf8 } from "./bytes";
import { signedIn, type Context, type Reply, type Route, type User } from "./directory-http";
import type { Env } from "./index";
import { Refused } from "./refused";
import { GIG_LINK_MINUTES, gigLinkTarget } from "./room-gig";
import { bandSetlistTarget, mySetlistTarget } from "./room-library";
import { bandInviteTarget } from "./room-members";
import { hmacKey } from "./session";

const MINUTE_MS = 60 * 1000;
const DAY_MINUTES = 24 * 60;
/** A band setlist code never ends (PLAN.md 9.3), because each opening is checked against the band. */
const NEVER_MINUTES = 10 * 365 * DAY_MINUTES;
/** A copy code carries up to 40 charts of 12,000 characters each. */
const MAX_CODE_BODY = 512 * 1024;

export const LANDING_PATH = /^\/c\/([^/]+)\/?$/;

export function createCodeTables(sql: SqlStorage) {
  sql.exec(`CREATE TABLE IF NOT EXISTS codes (
    code_id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    target_id TEXT NOT NULL,
    created_by TEXT NOT NULL,
    nonce TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    stopped_at INTEGER,
    created_at INTEGER NOT NULL
  )`);
  sql.exec(`CREATE INDEX IF NOT EXISTS codes_by_owner ON codes (created_by, kind, expires_at)`);
}

export type CodeRow = {
  code_id: string;
  kind: CodeKind;
  target_id: string;
  created_by: string;
  nonce: string;
  expires_at: number;
  stopped_at: number | null;
  created_at: number;
};

type Target = { targetId: string };

/** How a signed-in player gets each kind of code. A kind with no entry can't be made here: a guest code is made with its pass (worker/room-guest.ts), so it ends when the pass does. */
interface Minter {
  minutes: number;
  /** Hand back the player's live code of this kind instead of making another, so Stop this code stops the one link they shared. */
  reuse?: true;
  target(c: Context, user: User): Target | Promise<Target>;
}

const MINTERS: Partial<Record<CodeKind, Minter>> = {
  "friend-now": { minutes: 10, target: (_, user) => ({ targetId: user.user_id }) },
  "friend-link": { minutes: 7 * DAY_MINUTES, reuse: true, target: (_, user) => ({ targetId: user.user_id }) },
  band: { minutes: NEVER_MINUTES, reuse: true, target: bandInviteTarget },
  gig: { minutes: GIG_LINK_MINUTES, reuse: true, target: gigLinkTarget },
  "band-setlist": { minutes: NEVER_MINUTES, reuse: true, target: bandSetlistTarget },
  "my-setlist": { minutes: 7 * DAY_MINUTES, target: mySetlistTarget },
  "sync-check": { minutes: 10, target: (_, user) => ({ targetId: user.user_id }) },
};

const fieldsOf = (row: CodeRow): CodeFields => ({ kind: row.kind, codeId: row.code_id, expiresAt: row.expires_at, nonce: row.nonce });

async function payloadFor(env: Env, row: CodeRow): Promise<string> {
  const text = signedText(fieldsOf(row));
  const mac = await crypto.subtle.sign("HMAC", await hmacKey(env.SESSION_SECRET), utf8(`code:${text}`));
  return `${text}.${toBase64Url(new Uint8Array(mac))}`;
}

export async function codeView(env: Env, row: CodeRow) {
  const code = await payloadFor(env, row);
  return { kind: row.kind, code, link: `${env.APP_ORIGIN ?? ""}/c/${code}`, expiresAt: row.expires_at };
}

/**
 * Keeps a code made now, clearing out ended ones first. A code id already kept stays as it was, so a retry that names
 * the same id gets the first code back.
 */
export function storeCode(c: Context, code: Pick<CodeRow, "code_id" | "kind" | "target_id" | "created_by" | "expires_at">): CodeRow {
  c.sql.exec(`DELETE FROM codes WHERE expires_at <= ?`, c.now);
  c.sql.exec(
    `INSERT OR IGNORE INTO codes (code_id, kind, target_id, created_by, nonce, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    code.code_id,
    code.kind,
    code.target_id,
    code.created_by,
    toBase64Url(randomBytes(6)),
    code.expires_at,
    c.now,
  );
  return c.sql.exec<CodeRow>(`SELECT * FROM codes WHERE code_id = ?`, code.code_id).one();
}

/**
 * The row of a code that is real, not past its end time, and not stopped.
 * The signature is checked first, so a made-up code never reaches the table. With `expect`, a real code of another
 * kind is refused with its word before its end time is read, so an old code scanned in the wrong place says so.
 */
export async function liveCode(sql: SqlStorage, env: Env, payload: unknown, now: number, expect?: { kind: CodeKind; refusal: string }): Promise<CodeRow> {
  const fields = typeof payload === "string" ? readPayload(payload) : null;
  const mac = fields && fromBase64Url(fields.mac);
  const key = await hmacKey(env.SESSION_SECRET);
  if (!fields || !mac || !(await crypto.subtle.verify("HMAC", key, mac, utf8(`code:${signedText(fields)}`)))) throw new Refused("bad-code", 404);
  if (expect && fields.kind !== expect.kind) throw new Refused(expect.refusal);
  if (fields.expiresAt <= now) throw new Refused("code-ended", 410);
  const row = sql.exec<CodeRow>(`SELECT * FROM codes WHERE code_id = ?`, fields.codeId).toArray()[0];
  if (!row || row.kind !== fields.kind || row.expires_at !== fields.expiresAt) throw new Refused("code-replaced", 404);
  if (row.stopped_at !== null) throw new Refused("code-stopped", 410);
  return row;
}

/** The room name a live sync-check code opens (Test with a bandmate): `sync-` and the code's id. */
export const SYNC_ROOM = /^sync-([A-Za-z0-9_-]{16})$/;

/** Whether `codeId` is a sync-check code that is neither stopped nor ended, so its `sync-` room may open. */
export const syncCodeLive = (sql: SqlStorage, codeId: string, now: number) =>
  sql.exec(`SELECT 1 FROM codes WHERE code_id = ? AND kind = 'sync-check' AND stopped_at IS NULL AND expires_at > ?`, codeId, now).toArray().length > 0;

export const CODE_ROUTES: Record<string, Route> = {
  "POST /api/codes": Object.assign(async (c: Context): Promise<Reply> => {
    const kind = c.body.kind;
    const minter = typeof kind === "string" && (CODE_KINDS as readonly string[]).includes(kind) ? MINTERS[kind as CodeKind] : undefined;
    if (!minter) throw new Refused("bad-kind");
    const user = signedIn(c);
    const target = await minter.target(c, user);
    const lengthMs = Math.round(minter.minutes * (Number(c.env.CODE_MINUTE_MS) || MINUTE_MS));
    const reused = minter.reuse
      ? c.sql
          .exec<CodeRow>(
            `SELECT * FROM codes WHERE created_by = ? AND kind = ? AND target_id = ? AND stopped_at IS NULL AND expires_at > ? AND expires_at - created_at >= ? ORDER BY expires_at DESC LIMIT 1`,
            user.user_id,
            kind,
            target.targetId,
            c.now,
            lengthMs,
          )
          .toArray()[0]
      : undefined;
    if (reused) return { body: await codeView(c.env, reused) };
    const row = storeCode(c, {
      code_id: toBase64Url(randomBytes(12)),
      kind: kind as CodeKind,
      target_id: target.targetId,
      created_by: user.user_id,
      expires_at: c.now + lengthMs,
    });
    return { body: await codeView(c.env, row) };
  }, { maxBody: MAX_CODE_BODY }),

  /**
   * Test with a bandmate: a live sync-check code opens to the name of one bare room the two phones meet in. The code is a
   * secret only the two phones hold, so the room name is made from its id. The reply names no person, and a friend code
   * is refused here, so a scan that measures never adds a friend and a scan that adds a friend never measures.
   */
  async "POST /api/codes/sync-check"(c) {
    signedIn(c);
    const row = await liveCode(c.sql, c.env, c.body.code, c.now, { kind: "sync-check", refusal: "not-a-sync-code" });
    return { body: { room: `sync-${row.code_id}` } };
  },

  async "POST /api/codes/stop"(c) {
    const fields = typeof c.body.code === "string" ? readPayload(c.body.code) : null;
    const user = signedIn(c);
    const stopped = fields ? c.sql.exec(`UPDATE codes SET stopped_at = coalesce(stopped_at, ?) WHERE code_id = ? AND created_by = ?`, c.now, fields.codeId, user.user_id).rowsWritten : 0;
    if (stopped !== 1) throw new Refused("not-found", 404);
    return { body: { ok: true } };
  },
};

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);

type CodeRefusal = keyof typeof CODE_REFUSED;

const HEADLINE: Record<CodeRefusal, string> = {
  "bad-code": "This code doesn't work",
  "code-replaced": "This code doesn't work",
  "code-ended": "This code has ended",
  "code-stopped": "This code was stopped",
  "code-removed": "You were removed from this band",
};

/** A band invite stops when an admin taps Reset link (or Stop under Show as QR), so its link says it was reset. */
const BAND_HEADLINE: Partial<Record<CodeRefusal, string>> = {
  "code-stopped": "This link was reset",
};

/** A guest pass is the band's to end, so its link says so in a guest's words (PLAN.md 7.14). */
const GUEST_HEADLINE: Partial<Record<CodeRefusal, string>> = {
  "code-ended": "This pass has ended",
  "code-stopped": "This pass was ended by the band",
};
const GUEST_WHY = "Ask the band for a new pass.";

/** The server can't know the visitor's time zone, so the day is UTC's. */
const dayOf = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Why the landing page refused a code, with the day it ended or was reset. Both are read only after the signature checked out. */
function whyLine(sql: SqlStorage, reason: CodeRefusal, payload: string): string {
  const fields = readPayload(payload);
  if (fields && reason === "code-ended") return `This link ended on ${dayOf(fields.expiresAt)}. Ask for a fresh one.`;
  const stoppedAt = fields && reason === "code-stopped" ? sql.exec<{ stopped_at: number }>(`SELECT stopped_at FROM codes WHERE code_id = ?`, fields.codeId).toArray()[0]?.stopped_at : null;
  if (stoppedAt) return `This link was reset on ${dayOf(stoppedAt)}. Ask for a fresh one.`;
  return CODE_REFUSED[reason];
}

/**
 * `GET /c/<payload>`, the link inside every QR code. A live code goes on to the screen for its kind with the payload,
 * so a phone's own camera app and a plain browser land where the in-app scanner does. Anything else gets a short page saying why.
 */
export async function codeLanding(sql: SqlStorage, env: Env, payload: string): Promise<Response> {
  const origin = env.APP_ORIGIN ?? "";
  try {
    const row = await liveCode(sql, env, payload, Date.now());
    return new Response(null, { status: 302, headers: { Location: `${origin}/?open=${CODE_SCREEN[row.kind]}&code=${payload}`, "Cache-Control": "no-store" } });
  } catch (error) {
    if (!(error instanceof Refused) || !(error.reason in CODE_REFUSED)) throw error;
    const reason = error.reason as CodeRefusal;
    const kind = readPayload(payload)?.kind;
    const guest = kind === "guest" ? GUEST_HEADLINE[reason] : undefined;
    const title = guest ?? (kind === "band" ? BAND_HEADLINE[reason] : undefined) ?? HEADLINE[reason];
    const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${APP_NAME}</title><h1>${escapeHtml(title)}</h1><p>${escapeHtml(guest ? GUEST_WHY : whyLine(sql, reason, payload))}</p><p><a href="${escapeHtml(origin)}/">Open ${APP_NAME}</a></p></html>`;
    return new Response(page, { status: error.status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  }
}
