import { proofProblem, readProof, refuseProof } from "./auth-password";
import { closeRooms, queueVersionClose } from "./directory-account";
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
 * Deletes the signed-in account. The body must be `{confirm:"DELETE"}`, plus `currentKey` when the account has a
 * password; with none, the session must come from a sign-in in the last 10 minutes (else `reauth-needed`).
 * Bands are left first. The session is bumped and room sockets closed, then the users row and its sign-in rows go.
 * The @name is held for 30 days. The reply clears the cookie.
 */
export async function deleteAccount(c: Context): Promise<Reply> {
  if (c.body.confirm !== CONFIRM) throw new Refused("bad-confirm");
  const user = signedIn(c);
  const proof = await readProof(c);
  // Checked before anything is touched; checked again with the write below, in case a password was set meanwhile.
  const problem = proofProblem(c, user, proof);
  if (problem) refuseProof(c, problem, proof);
  await leaveEveryBand(c, user.user_id);
  await c.env.ROOM.getByName(selfRoomId(user.user_id)).clearSelfBackup();
  const late = c.storage.transactionSync(() => {
    const current = signedIn(c);
    const again = proofProblem(c, current, proof);
    if (again) return again;
    queueVersionClose(c, current);
    holdHandle(c.sql, current.handle, current.user_id, c.now);
    c.sql.exec(`DELETE FROM passkeys WHERE user_id = ?`, current.user_id);
    c.sql.exec(`DELETE FROM backup_codes WHERE user_id = ?`, current.user_id);
    c.sql.exec(`DELETE FROM google_logins WHERE user_id = ?`, current.user_id);
    c.sql.exec(`DELETE FROM passwords WHERE user_id = ?`, current.user_id);
    // The address is free at once, unlike the @name: only someone who can read its mail can confirm it.
    c.sql.exec(`DELETE FROM email_codes WHERE user_id = ?1 OR email IN (SELECT email FROM account_emails WHERE user_id = ?1)`, current.user_id);
    c.sql.exec(`DELETE FROM account_emails WHERE user_id = ?`, current.user_id);
    c.sql.exec(`DELETE FROM challenges WHERE user_id = ?`, current.user_id);
    c.sql.exec(`DELETE FROM users WHERE user_id = ?`, current.user_id);
    c.sql.exec(`DELETE FROM revoked_sessions WHERE user_id = ?`, current.user_id);
    return null;
  });
  if (late) refuseProof(c, late, proof);
  await closeRooms(c.storage, c.env);
  return { body: { ok: true }, signOut: true };
}
