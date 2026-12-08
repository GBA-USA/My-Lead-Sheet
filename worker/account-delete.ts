import { closeRooms } from "./directory-account";
import { signedIn, type Context, type Reply } from "./directory-http";
import { selfRoomId } from "./room-backup";
import { leaveEveryBand } from "./room-members";
import { Refused } from "./refused";

/** How long a deleted account's @name stays taken. */
export const HANDLE_HOLD_MS = 30 * 24 * 60 * 60 * 1000;

const CONFIRM = "DELETE";

/** True while a deleted account still holds this @name. */
export function heldHandle(sql: SqlStorage, handle: string, now: number): boolean {
  return sql.exec(`SELECT 1 FROM held_handles WHERE handle = ? AND held_until > ?`, handle, now).toArray().length > 0;
}

/** @names already on an account, plus holds that have not expired, for one base name and its numbered clashes. */
export function handlesInUse(sql: SqlStorage, base: string, now: number): Set<string> {
  return new Set(
    sql
      .exec<{ handle: string }>(
        `SELECT handle FROM users WHERE handle = ?1 OR handle GLOB ?1 || '[0-9]*'
         UNION
         SELECT handle FROM held_handles WHERE held_until > ?2 AND (handle = ?1 OR handle GLOB ?1 || '[0-9]*')`,
        base,
        now,
      )
      .toArray()
      .map((row) => row.handle),
  );
}

function holdHandle(sql: SqlStorage, handle: string, userId: string, now: number) {
  sql.exec(`DELETE FROM held_handles WHERE held_until <= ?`, now);
  sql.exec(
    `INSERT INTO held_handles (handle, user_id, held_until) VALUES (?, ?, ?)
     ON CONFLICT (handle) DO UPDATE SET user_id = excluded.user_id, held_until = excluded.held_until`,
    handle,
    userId,
    now + HANDLE_HOLD_MS,
  );
}

/**
 * Deletes the signed-in account. The body must be `{confirm:"DELETE"}`.
 * Bands are left first. The session is bumped and room sockets closed, then the users row and its sign-in rows go.
 * The @name is held for 30 days. The reply clears the cookie.
 */
export async function deleteAccount(c: Context): Promise<Reply> {
  if (c.body.confirm !== CONFIRM) throw new Refused("bad-confirm");
  const user = signedIn(c);
  await leaveEveryBand(c, user.user_id);
  await c.env.ROOM.getByName(selfRoomId(user.user_id)).clearSelfBackup();
  c.storage.transactionSync(() => {
    const current = signedIn(c);
    const version = current.session_version + 1;
    c.sql.exec(`UPDATE users SET session_version = ? WHERE user_id = ?`, version, current.user_id);
    c.sql.exec(
      `INSERT INTO room_closes (user_id, room_id, version) SELECT user_id, room_id, ? FROM open_rooms WHERE user_id = ?
       ON CONFLICT (user_id, room_id) DO UPDATE SET version = excluded.version`,
      version,
      current.user_id,
    );
    c.sql.exec(`DELETE FROM open_rooms WHERE user_id = ?`, current.user_id);
    holdHandle(c.sql, current.handle, current.user_id, c.now);
    c.sql.exec(`DELETE FROM passkeys WHERE user_id = ?`, current.user_id);
    c.sql.exec(`DELETE FROM backup_codes WHERE user_id = ?`, current.user_id);
    c.sql.exec(`DELETE FROM google_logins WHERE user_id = ?`, current.user_id);
    c.sql.exec(`DELETE FROM passwords WHERE user_id = ?`, current.user_id);
    c.sql.exec(`DELETE FROM challenges WHERE user_id = ?`, current.user_id);
    c.sql.exec(`DELETE FROM users WHERE user_id = ?`, current.user_id);
  });
  await closeRooms(c.storage, c.env);
  return { body: { ok: true }, signOut: true };
}
