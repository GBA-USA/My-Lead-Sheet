import subprocess, sys, re, pathlib, json
root = pathlib.Path(__file__).resolve().parents[2]
M = [
 ("M1", "sweep", "worker/room-gig.ts", 'return { body: await fromRoom(roomOf(c, bandId).gigList(signedIn(c).user_id)) };', 'return { body: await fromRoom(roomOf(c, bandId).gigList(caller(c).id)) };', "one more route on caller: gig/list"),
 ("M2", "claim with no account", "worker/guest-session.ts", 'const ATTRIBUTES = "Path=/; HttpOnly; Secure; SameSite=Lax";', 'const ATTRIBUTES = "Path=/; Secure; SameSite=Lax";', "mls_guest without HttpOnly"),
 ("M3", "same key again", "worker/room-guest.ts", 'const holder = retried ?? userId;', 'const holder = keyHash === "never" ? (retried ?? userId) : userId;', "the claim key retry ignored"),
 ("M4", "each route", "worker/directory-inbox.ts", '  if (roomId.startsWith("dm_")) throw new Refused("not-a-member", 403);\n}', '}', "no dm_ refusal for a guest"),
 ("M5", "socket", "worker/directory.ts", 'return sql.exec(`SELECT 1 FROM guest_gigs WHERE user_id = ? AND band_id = ? LIMIT 1`, guestId, roomId).toArray().length > 0;', 'return sql.exec(`SELECT 1 FROM guest_gigs WHERE user_id = ? AND (band_id = ? OR 1) LIMIT 1`, guestId, roomId).toArray().length > 0;', "authorizeGuestRoom skips the band check"),
 ("M6", "session wins", "worker/directory-http.ts", '''  const user = currentUser(c.sql, c.session);
  if (user) return { id: user.user_id, name: user.display_name, kind: "account" };
  const guest = currentGuest(c.sql, c.guest);
  return guest ? { id: guest.guest_id, name: "", kind: "guest" } : null;''', '''  const guest = currentGuest(c.sql, c.guest);
  if (guest) return { id: guest.guest_id, name: "", kind: "guest" };
  const user = currentUser(c.sql, c.session);
  return user ? { id: user.user_id, name: user.display_name, kind: "account" } : null;''', "the guest cookie read before the session"),
 ("M7", "cookie kinds", "worker/directory-http.ts", 'return row && row.version === guest?.version ? row : null;', 'return row ?? null;', "the guests row version not compared"),
 ("M8", "in-band", "worker/room-guest.ts", 'const claimed = await fromRoom(room.guestClaim(me?.id ?? `guest_${toBase64Url(randomBytes(16))}`, passId, c.now, keyHash));', 'const claimed = await fromRoom(room.guestClaim(key !== null ? `guest_${toBase64Url(randomBytes(16))}` : (me?.id ?? ""), passId, c.now, keyHash));', "a claim key makes a new guest even for a signed-in caller"),
 ("M9", "chat name", "worker/room-guest.ts", '  if (!isGuestId(author.userId)) return author;', '  if (isGuestId(author.userId) || !isGuestId(author.userId)) return author;', "the guest's name not taken from the pass"),
 ("M10", "me and backup", "worker/index.ts", '''  if (traffic !== "room") return null;
  const guest = await readGuest(env.SESSION_SECRET, request.headers.get("Cookie"), now);
  if (!guest || !(await directory.authorizeGuestRoom(guest.guestId, guest.version, roomOf(guest.guestId)))) return null;''', '''  const guest = await readGuest(env.SESSION_SECRET, request.headers.get("Cookie"), now);
  if (!guest || (traffic === "room" && !(await directory.authorizeGuestRoom(guest.guestId, guest.version, roomOf(guest.guestId))))) return null;''', "the backup path takes a guest cookie"),
 ("M11", "busy", "worker/usage-limits.ts", 'export const CODE_GUEST_CALLS = 30;', 'export const CODE_GUEST_CALLS = 31;', "one more call per code"),
 ("M12", "sweep after end", "worker/room-guest.ts", 'row.revoked ? "revoked" : row.expires_at <= now ||', 'row.revoked ? "revoked" : row.expires_at <= now - 1e12 ||', "a pass past its end still live"),
 ("M13", "sweep after revoke", "worker/room-guest.ts", 'row.revoked ? "revoked" : row.expires_at', 'false ? "revoked" : row.expires_at', "a revoked pass still live"),
 ("M14", "readGuest", "worker/guest-session.ts", '  if (now >= guest.issuedAt + LIFETIME_MS || guest.issuedAt > now + CLOCK_SLACK_MS) return null;\n', '  if (guest.issuedAt > now + CLOCK_SLACK_MS) return null;\n', "no 8-day end on the cookie"),
 ("M15", "claim key and code variants", "worker/room-guest.ts", 'const CLAIM_KEY = /^[A-Za-z0-9_-]{22}$/;', 'const CLAIM_KEY = /^[A-Za-z0-9_+-]{21,23}$/;', "a looser claim key"),
 ("M16", "claim with no account", "worker/room-guest.ts", '    c.sql.exec(`INSERT OR IGNORE INTO guest_gigs (user_id, band_id, gig_id) VALUES (?, ?, ?)`, holder, opening.bandId, opening.gigId);\n    if (me?.kind === "account") return { body: opening };', '    if (me?.kind === "account") return { body: opening };', "the guest's gig not noted"),
]
only = sys.argv[1:]
rows = []
for mid, case, path, old, new, what in M:
    if only and mid not in only: continue
    f = root / path
    text = f.read_text()
    assert text.count(old) == 1, (mid, "not found once")
    f.write_text(text.replace(old, new))
    try:
        out = subprocess.run("timeout 900 npm run check:guest-identity", shell=True, cwd=root, capture_output=True, text=True).stdout
    finally:
        f.write_text(text)
    fails = [l[5:].split(":")[0] for l in out.splitlines() if l.startswith("FAIL ")]
    tsc = "error TS" in out
    hit = any(x.startswith(case) for x in fails)
    rows.append((mid, what, path, case, hit, fails, tsc))
    print(f"{mid} {'RED' if hit else 'MISSED'} target={case!r} tsc_error={tsc} fails={fails}", flush=True)
json.dump(rows, open(str(root / "reports/signin-guest-identity/logs/mutations.json"), "w"), indent=1)
