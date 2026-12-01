# Prelaunch audit

Engineering checklist of the Groovist app (My-Lead-Sheet) on branch `mls-int-20261113` at `a286699` (merge of PR 153). Front end in `src/`, Cloudflare Worker in `worker/`. Read 2026-12-01. No app code was changed. This is a code checklist, not a legal opinion.

## Ranked fixes

### 1. High — No age question before an account is created

- **Where:** `src/account.tsx:352-367` (Create an account). The server accepts the same sign-up with no age field: `worker/directory-account.ts:327` (passkey create), `:335` (passkey finish), `:411` (Google start), `:445` (password create).
- **Problem:** The create screen asks for a name, and then a passkey, a Google account, or an @name and password. Nothing asks whether the person is 13 or older, and the Worker does not refuse a create call that skips the screen. Google sign-up stores the email address Google returns (`worker/auth-google.ts:118`, `worker/directory-account.ts:258-263`). Signed-out use keeps songs on the phone; the gap is the account itself.
- **Fix:** Ask "Are you 13 or older?" on the create screen before any create button runs, and have each create route refuse the call unless the request carries that answer. A screen-only check can be skipped by calling the API.
- **Size:** Small. One question on the create screen and a check on the four create routes.

### 2. High — No reachable takedown contact for charts people store

- **Where:** `scripts/build-privacy.ts:4` and `:57-58` (the page the app actually serves). `src/account.tsx:555` and `src/library-lists.tsx:217` link only that page. `legal/TERMS-DRAFT.md:36-47` names a takedown contact as "Brian Pruitt (contact details to be added)" and says the draft is not in force (`legal/TERMS-DRAFT.md:7`).
- **Problem:** People already store and share whole charts (fix 3). The served app has no takedown page, no postal address, no phone, and no email. The privacy page's contact line is the same placeholder, so a reader cannot write to anyone. The Worker has no route that deletes a stored chart or a band song when a notice arrives.
- **Fix:** Put a real contact (name, email, postal address, phone) on a page the app links, and add a Worker path an operator can use to remove one stored chart by id. Filling the placeholder in `VITE_PRIVACY_CONTACT` / `PRIVACY_CONTACT` does not by itself add the remove path.
- **Size:** Small for the page and the link. Medium once the remove path has to find a chart in a backup room and in a band room.

### 3. High — Lyric lines and chords are stored on the server and copied to other accounts

- **Where:** Songs are ChordPro text, and a chart line can carry lyrics (`src/types.ts:5-8`). A signed-in phone syncs that text into `backup_items` (`worker/room-backup.ts:75`, described at `src/data-kinds.ts:129-131`). Sharing into a band writes the whole chart (`worker/room-library.ts:172-176`, `songText` at `:426`, described at `src/data-kinds.ts:147-149`). The same text is what a gig pack and a song message send on.
- **Problem:** The server keeps the words and the chords, and a share copies them to bandmates. `legal/TERMS-DRAFT.md:19-24` says the opposite (no lyrics stored, shares carry metadata only). That file is not served. The privacy page does say the backup and the band library hold the charts, so the served page and the draft disagree with each other.
- **Fix:** Make the served pages describe what is stored: whole charts, words included, copied to people the player shares with. Pair that with the remove path in fix 2 so a notice can take one chart out. Stripping lyric lines out of the stored chart would be a different, larger change and would break the sheet the band plays from.
- **Size:** Medium for the copy and the remove path. Large only if lyric lines are dropped from server storage.

### 4. Medium — Preview mode mints an account with no sign-in

- **Where:** `worker/directory-account.ts:115` and `:403-408`. The phone takes it when the config says so (`src/account.tsx:91-101`, `src/sign-in-methods.ts:64`).
- **Problem:** If `PREVIEW_OPEN_ACCESS` is `"1"`, `POST /api/preview-enter` creates a user named "Band member" and sets the session cookie. No password, passkey, or Google check. Both `worker/wrangler.jsonc` slots are `""` today (`:33`, `:56`), so a normal deploy does not turn this on. A one-variable change turns it on for every signed-out phone.
- **Fix:** Leave the variable unset on any deploy people can open. Remove the route, or refuse it unless the environment is one named test host.
- **Size:** Small.

### 5. Medium — The privacy page tells people to ask for account deletion, and nothing deletes an account

- **Where:** `scripts/build-privacy.ts:54-55`. No Worker route deletes a `users` row (searched `worker/` for `DELETE FROM users` and an account-delete path; none).
- **Problem:** The page says to write to the contact and name the account. The contact line has no address (fix 2), and the API has no delete. Signing out clears the cookie only (`worker/directory-account.ts:485-487`).
- **Fix:** Add a signed-in route that removes the account's rows (user, passkeys, Google link, password, backup room) and document it on the privacy page next to a real contact.
- **Size:** Medium. The backup lives in a separate Durable Object (`self:<userId>`, `worker/room-backup.ts:5`), so the route has to clear that room too.

### 6. Low — Create-account routes have no cap

- **Where:** `worker/directory-account.ts:327`, `:411`, `:445`, and `:403`.
- **Problem:** Password sign-in waits after wrong tries (`worker/directory-account.ts:460-470`). The create routes do not. A script can open as many accounts as it wants, each of which can then store charts.
- **Fix:** Reuse the per-address wait that sign-in already has, on the create routes.
- **Size:** Small.

## Checklist

### 1. Age gate at sign-up — fail

See fix 1. There is no age field, no birthday, and no "13 or older" check in `src/` or `worker/`.

### 2. Fonts self-hosted — pass

`src/main.tsx:3-8` imports Inter and IBM Plex Mono from `@fontsource`. `index.html` has no font stylesheet. `src/styles.css` names those families (`:324`, `:1529`) and does not `@import` a font host. Worker HTML (`worker/codes.ts`) and the privacy page (`scripts/build-privacy.ts:24`) use the browser's default fonts.

The lockfile resolves `@fontsource/inter@5.3.0` and `@fontsource/ibm-plex-mono@5.3.0`. Those packages' CSS point at `url(./files/*.woff2)` and contain no `http` URL. Vite bundles those files with the app. No Google Fonts, Typekit, Bunny, or other font CDN showed up in `src/`, `worker/`, `public/`, or `functions/`.

### 3. Session replay and third-party tracking — pass in the repo

`package.json` dependencies are React, the two font packages, `jsqr`, and `qrcode-generator`. No analytics, session-replay, or tag-manager package. Searched `src/`, `worker/`, `public/`, and `functions/` for the usual tracker hosts and calls (gtag, PostHog, Sentry, FullStory, LogRocket, Mixpanel, Amplitude, Hotjar, Cloudflare insights, Facebook pixel). None.

`worker/README.md:59` still names a secret `CF_ANALYTICS_TOKEN`. No code reads it.

Other calls off the phone, none of them a tracker:

- Song search sends the typed title to MusicBrainz and can open a Google search the player taps (`data/song-search.json`, `src/song-search.ts:27-45`). A paste with no title can send up to two sung lines as a title search (`src/song-search.ts:6-7`). The privacy page says so (`scripts/build-privacy.ts:43-45`).
- A live-gig link asks `stun.cloudflare.com` for a public network address (`src/sync-history.ts:38`). The privacy page says so.
- Google sign-in is the player choosing Google (`worker/auth-google.ts`).

There is no consent banner. There is nothing on the page that is a tracker to consent to. The MusicBrainz and STUN calls are part of the feature and are described on the privacy page.

### 4. Unsubscribe link and postal address on email — not applicable

No code sends mail. Searched `worker/` and `src/` for a mail API, an unsubscribe link, and a postal address used as a sender. The only email the server stores is the address Google returns for sign-in (`worker/directory-account.ts:52-58`). It is not used to send a message. Inbox "mute" (`worker/directory-inbox.ts:304`) is a row on the in-app thread, not an email.

### 5. Auto-renewal terms beside a paid plan — not applicable

No paid plan, no Stripe (or other) checkout, and no Subscribe, Upgrade, or price button in `src/` or `worker/`. The word "Upgrade" appears as a WebSocket header (`worker/index.ts:39`), not a purchase. There is no control to put renewal terms beside.

### 6. DMCA agent / takedown contact — fail

See fixes 2 and 3. The draft in `legal/` names the notice fields and a contact with no details, and the app does not serve that draft.

### 7. SQL injection — pass

Every database call in the shipping Worker uses a `?` binding, or the SQL text is fixed in the source. Details and the full site list are below. The phone does not run SQL: songs sit in `localStorage` (`src/storage.ts`) and the sync log sits in IndexedDB (`src/phone-db.ts`). `functions/` only forwards `/api/*` to the Worker.

### 8. Auth, secrets, copyright

- **Auth.** The room and backup doors require a signed session (`worker/index.ts:38-47`). Writes also require the app's Origin. The session cookie is `HttpOnly`, `Secure`, `SameSite=Lax`, HMAC-signed, and refused if the secret is missing or shorter than 32 characters (`worker/session.ts:16-19`). Band and chat routes call `signedIn`, then the room checks membership with `inRoom` / `requireAdmin` / `shutOut` (`worker/room-members.ts:45-60`). A band room with a meta row turns a non-member away (`worker/room.ts:111`). Backup is only `/api/backup`, and the room name is `self:<userId>` taken from the session, not from the URL (`worker/room-backup.ts:5`, `:51`). The public room URL pattern does not allow a colon (`worker/index.ts:30`), so one account cannot address another's backup room. The password salt for an unknown @name is an HMAC of that name, same shape as a real salt (`worker/auth-password.ts:51`), so the salt route does not hand back a different shape for "no such user".
- **The one auth gap to fix** is preview entry (fix 4). Create routes are open on purpose and have no cap (fix 6).
- **Secrets in the repo.** `worker/wrangler.jsonc` vars are empty strings. `.gitignore` ignores `.dev.vars` and `.env*`. Secrets the README names (`SESSION_SECRET`, `PASSWORD_PEPPER`, `GOOGLE_CLIENT_SECRET`, and the others at `worker/README.md:59`) are not in the tree. Strings such as `check-only-password-pepper-0123456789abcdef` (`scripts/app-page.ts:9`) are check fixtures, not a deploy secret.
- **Copyright.** See fix 3. Charts with lyric lines and chords are stored and shared. The served privacy page says that. The terms draft says the opposite and is not served.

## Auth routes that stay open on purpose

These do not call `signedIn`. Each one is a sign-in step, a public lookup, or the preview hole in fix 4.

| Route | File:line | Why it is open |
|---|---|---|
| `GET /api/health` | `worker/index.ts:53` | Liveness only |
| `GET /c/…` code landing | `worker/directory.ts:29-30` | Signature is checked before any row is read (`worker/codes.ts:103-110`) |
| `POST /api/auth/passkey/create/options` and `…/finish` | `worker/directory-account.ts:327`, `:335` | Creating an account |
| `POST /api/auth/passkey/sign-in/options` and `…/finish` | `:364`, `:369` | Signing in |
| `GET /api/auth/config` | `:399` | Which sign-in buttons to show |
| `POST /api/preview-enter` | `:403` | Open only when the preview variable is `"1"` (fix 4) |
| `POST /api/auth/google/start` | `:411` | Signs in, or links, after Google. Linking requires a session |
| `GET /api/auth/google/callback` | `:420` | Google's redirect. State cookie is checked (`:425`) |
| `POST /api/auth/password/salt`, `…/create`, `…/sign-in` | `:437`, `:445`, `:460` | Password sign-up and sign-in |
| `POST /api/auth/sign-out` | `:485` | Clears the cookie |

Every other Directory route in `worker/codes.ts`, `directory-friends.ts`, `directory-inbox.ts`, `room-export.ts`, `room-gig.ts`, `room-guest.ts`, `room-library.ts`, `room-members.ts`, and `room-notes.ts` calls `signedIn` before it reads or writes. `worker/room-sync-log.ts` defines sync routes that call `signedIn`, and nothing in `worker/directory.ts` mounts them, so they are not on the public API.

## SQL

198 `sql.exec` call sites in `worker/`. No `.prepare`, `.batch`, or tagged `sql` template. Four of them splice a name into the text (`worker/room-chat.ts:20`, `:24`, `worker/room-sync-log.ts:62`, `:72`). None of the four take that name from the request:

- `worker/room-chat.ts:18-26` checks `table` and `name` against `SQL_NAME` (`/^[a-z][a-z0-9_]*$/`) and `type` against a fixed set, then throws, before `PRAGMA` (`:20`) or `ALTER` (`:24`). Callers pass the constants `"messages"` / `MESSAGE_COLUMNS_ADDED` and `"gigs"` / `GIG_COLUMNS_ADDED` (`worker/room-chat.ts:42`, `worker/room-gig.ts:63`).
- `worker/room-sync-log.ts:31` sets `COLUMNS` to a fixed column list. `:62` and `:72` splice that constant. The row values are `?` bindings.

These are fixed text passed through a variable, not request text:

- `worker/directory-account.ts:96` runs the `SCHEMA` array at `:11-72`, fixed `CREATE` text.
- `worker/room-export.ts:113-117` and `worker/room-gig.ts:259-262` pass a query through a variable. The only arguments are the two fixed `SELECT` strings at each site.

Two bindings that look like pattern injection and are not: `worker/directory-account.ts:108` uses `GLOB` with a bound `?`, and the value is `handleFromName`, which keeps only `a-z` and `0-9` (`src/handle.ts:5-11`). `worker/room-library.ts:258-259` passes a JSON array to `json_each(?)` as a binding, not as SQL text.

`src/` and `functions/` have no SQL calls. `spike/server/worker.js` is a drill, not the app. Its three statements are fixed text (`:17` CREATE, `:30` SELECT, `:63` INSERT with `?`).

`scripts/check-sql-audit.ts` is the repo's own checker (static pass plus a Miniflare pass). This audit did the static pass by reading every call. The Miniflare half was not run: `node_modules` is not installed in this checkout.

### Every Worker query site

- `worker/codes.ts:22` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS codes ( code_id TEXT PRIMARY KEY, kind TEXT NOT NULL, target_id TEXT NOT NULL, created_by TEXT NOT NULL, nonce TE`
- `worker/codes.ts:32` CREATE — fixed text, no value from the request. `CREATE INDEX IF NOT EXISTS codes_by_owner ON codes (created_by, kind, expires_at)`
- `worker/codes.ts:84` DELETE — values bound with `?`. `DELETE FROM codes WHERE expires_at <= ?`
- `worker/codes.ts:85` INSERT — values bound with `?`. `INSERT OR IGNORE INTO codes (code_id, kind, target_id, created_by, nonce, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
- `worker/codes.ts:95` SELECT — values bound with `?`. `SELECT * FROM codes WHERE code_id = ?`
- `worker/codes.ts:110` SELECT — values bound with `?`. `SELECT * FROM codes WHERE code_id = ?`
- `worker/codes.ts:125` SELECT — values bound with `?`. `SELECT * FROM codes WHERE created_by = ? AND kind = ? AND target_id = ? AND stopped_at IS NULL AND expires_at > ? ORDER BY expires_at DESC L`
- `worker/codes.ts:153` UPDATE — values bound with `?`. `UPDATE codes SET stopped_at = coalesce(stopped_at, ?) WHERE code_id = ? AND created_by = ?`
- `worker/codes.ts:184` SELECT — values bound with `?`. `SELECT stopped_at FROM codes WHERE code_id = ?`
- `worker/directory-account.ts:96` CALL — SQL text is the variable `statement`, and every caller passes a fixed string. `statement`
- `worker/directory-account.ts:108` SELECT — values bound with `?`. `SELECT handle FROM users WHERE handle = ?1 OR handle GLOB ?1 || '[0-9]*'`
- `worker/directory-account.ts:120` SELECT — values bound with `?`. `SELECT 1 FROM users WHERE handle = ?`
- `worker/directory-account.ts:133` SELECT — values bound with `?`. `SELECT * FROM passkeys WHERE user_id = ? ORDER BY created_at`
- `worker/directory-account.ts:137` SELECT — values bound with `?`. `SELECT * FROM google_logins WHERE user_id = ? ORDER BY created_at`
- `worker/directory-account.ts:141` SELECT — values bound with `?`. `SELECT created_at FROM passwords WHERE user_id = ?`
- `worker/directory-account.ts:148` DELETE — values bound with `?`. `DELETE FROM passkeys WHERE credential_id = ? AND user_id = ?`
- `worker/directory-account.ts:149` DELETE — values bound with `?`. `DELETE FROM google_logins WHERE sub = ? AND user_id = ?`
- `worker/directory-account.ts:150` DELETE — values bound with `?`. `DELETE FROM passwords WHERE user_id = ?`
- `worker/directory-account.ts:167` INSERT — values bound with `?`. `INSERT INTO users (user_id, handle, display_name, created_at, session_version) VALUES (?, ?, ?, ?, 1)`
- `worker/directory-account.ts:176` UPDATE — values bound with `?`. `UPDATE users SET session_version = ? WHERE user_id = ?`
- `worker/directory-account.ts:177` INSERT — values bound with `?`. `INSERT INTO room_closes (user_id, room_id, version) SELECT user_id, room_id, ? FROM open_rooms WHERE user_id = ? ON CONFLICT (user_id, room_id) DO UPDATE SET version = excluded.version`
- `worker/directory-account.ts:183` DELETE — values bound with `?`. `DELETE FROM open_rooms WHERE user_id = ?`
- `worker/directory-account.ts:193` DELETE — values bound with `?`. `DELETE FROM challenges WHERE expires_at <= ?`
- `worker/directory-account.ts:194` INSERT — values bound with `?`. `INSERT INTO challenges (challenge, purpose, user_id, display_name, expires_at) VALUES (?, ?, ?, ?, ?)`
- `worker/directory-account.ts:201` DELETE — values bound with `?`. `DELETE FROM challenges WHERE challenge = ? RETURNING purpose, user_id, display_name, expires_at`
- `worker/directory-account.ts:221` INSERT — values bound with `?`. `INSERT INTO passwords (user_id, salt, key_mac, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET salt = excluded.salt, key_mac = excluded.key_mac`
- `worker/directory-account.ts:234` SELECT — values bound with `?`. `SELECT latest, (SELECT count(*) FROM password_misses WHERE counter = ?1 AND at > latest - ?2) AS misses FROM (SELECT max(at) AS latest FROM password_misses WHERE counter = ?1)`
- `worker/directory-account.ts:256` SELECT — values bound with `?`. `SELECT user_id FROM google_logins WHERE sub = ?`
- `worker/directory-account.ts:258` INSERT — values bound with `?`. `INSERT INTO google_logins (sub, user_id, email, created_at, last_used_at) VALUES (?1, ?2, ?3, ?4, ?4) ON CONFLICT (sub) DO UPDATE SET email = excluded.email, last_used_at = excluded.last_used_at`
- `worker/directory-account.ts:302` DELETE — values bound with `?`. `DELETE FROM password_misses WHERE at <= ?`
- `worker/directory-account.ts:303` INSERT — values bound with `?`. `INSERT INTO password_misses (counter, at) VALUES (?, ?)`
- `worker/directory-account.ts:317` SELECT — values bound with `?`. `SELECT 1 FROM passkeys WHERE credential_id = ?`
- `worker/directory-account.ts:323` INSERT — values bound with `?`. `INSERT INTO passkeys (credential_id, user_id, public_key, sign_count, created_at) VALUES (?, ?, ?, ?, ?)`
- `worker/directory-account.ts:373` SELECT — values bound with `?`. `SELECT * FROM passkeys WHERE credential_id = ?`
- `worker/directory-account.ts:378` UPDATE — values bound with `?`. `UPDATE passkeys SET sign_count = max(sign_count, ?), last_used_at = ? WHERE credential_id = ?`
- `worker/directory-account.ts:426` DELETE — values bound with `?`. `DELETE FROM challenges WHERE challenge = ? RETURNING purpose, user_id, display_name, expires_at`
- `worker/directory-account.ts:441` SELECT — values bound with `?`. `SELECT p.salt FROM passwords p JOIN users u ON u.user_id = p.user_id WHERE u.handle = ?`
- `worker/directory-account.ts:452` SELECT — values bound with `?`. `SELECT 1 FROM users WHERE handle = ?`
- `worker/directory-account.ts:467` SELECT — values bound with `?`. `SELECT u.*, p.key_mac FROM users u JOIN passwords p ON p.user_id = u.user_id WHERE u.handle = ?`
- `worker/directory-account.ts:472` DELETE — values bound with `?`. `DELETE FROM password_misses WHERE counter = ?`
- `worker/directory-account.ts:498` INSERT — values bound with `?`. `INSERT OR IGNORE INTO open_rooms (user_id, room_id) VALUES (?, ?)`
- `worker/directory-account.ts:504` SELECT — fixed text, no value from the request. `SELECT * FROM room_closes`
- `worker/directory-account.ts:509` DELETE — values bound with `?`. `DELETE FROM room_closes WHERE user_id = ? AND room_id = ? AND version = ?`
- `worker/directory-friends.ts:7` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS friendships ( low_id TEXT NOT NULL, high_id TEXT NOT NULL, state TEXT NOT NULL, asked_by TEXT NOT NULL, updated_a`
- `worker/directory-friends.ts:15` CREATE — fixed text, no value from the request. `CREATE INDEX IF NOT EXISTS friendships_by_high ON friendships (high_id)`
- `worker/directory-friends.ts:36` SELECT — values bound with `?`. `SELECT state, asked_by FROM friendships WHERE low_id = ? AND high_id = ?`
- `worker/directory-friends.ts:39` INSERT — values bound with `?`. `INSERT INTO friendships (low_id, high_id, state, asked_by, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (low_id, high_id) DO UPDATE SET st`
- `worker/directory-friends.ts:54` SELECT — values bound with `?`. `SELECT u.user_id, u.handle, u.display_name, f.state, f.asked_by FROM friendships f JOIN users u ON u.user_id = CASE WHEN f.low_id = ?1 THEN `
- `worker/directory-friends.ts:98` SELECT — values bound with `?`. `SELECT user_id FROM users WHERE handle = ?`
- `worker/directory-friends.ts:126` DELETE — values bound with `?`. `DELETE FROM friendships WHERE low_id = ? AND high_id = ? AND state = 'requested' AND asked_by = ?`
- `worker/directory-http.ts:15` SELECT — values bound with `?`. `SELECT * FROM users WHERE user_id = ?`
- `worker/directory-inbox.ts:21` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS inbox ( user_id TEXT NOT NULL, room_id TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, last_seq INTEGER N`
- `worker/directory-inbox.ts:33` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS dm_index ( pair_key TEXT PRIMARY KEY, room_id TEXT NOT NULL UNIQUE )`
- `worker/directory-inbox.ts:41` INSERT — values bound with `?`. `INSERT INTO inbox (user_id, room_id, kind, title, last_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (user_id, room_id) DO UPDATE SET title = exclu`
- `worker/directory-inbox.ts:52` DELETE — values bound with `?`. `DELETE FROM inbox WHERE user_id = ? AND room_id = ?`
- `worker/directory-inbox.ts:153` SELECT — values bound with `?`. `SELECT a.room_id FROM band_rooms a JOIN band_rooms b ON a.room_id = b.room_id WHERE a.user_id = ? AND b.user_id = ?`
- `worker/directory-inbox.ts:166` SELECT — values bound with `?`. `SELECT pair_key FROM dm_index WHERE room_id = ?`
- `worker/directory-inbox.ts:177` INSERT — values bound with `?`. `INSERT OR IGNORE INTO dm_index (pair_key, room_id) VALUES (?, ?)`
- `worker/directory-inbox.ts:178` SELECT — values bound with `?`. `SELECT room_id FROM dm_index WHERE pair_key = ?`
- `worker/directory-inbox.ts:190` INSERT — values bound with `?`. `INSERT INTO inbox (user_id, room_id, kind, title, last_seq, last_read_seq, preview, last_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONF`
- `worker/directory-inbox.ts:212` SELECT — values bound with `?`. `SELECT * FROM inbox WHERE user_id = ? ORDER BY last_at DESC, room_id`
- `worker/directory-inbox.ts:297` UPDATE — values bound with `?`. `UPDATE inbox SET last_read_seq = max(last_read_seq, ?) WHERE user_id = ? AND room_id = ?`
- `worker/directory-inbox.ts:304` UPDATE — values bound with `?`. `UPDATE inbox SET muted_until = ? WHERE user_id = ? AND room_id = ?`
- `worker/room-backup.ts:56` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS backup_items (key TEXT PRIMARY KEY, kind TEXT NOT NULL, value TEXT, rev INTEGER NOT NULL)`
- `worker/room-backup.ts:57` CREATE — fixed text, no value from the request. `CREATE INDEX IF NOT EXISTS backup_items_by_rev ON backup_items (rev)`
- `worker/room-backup.ts:58` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS backup_shape (id INTEGER PRIMARY KEY CHECK (id = 1), shape TEXT NOT NULL)`
- `worker/room-backup.ts:59` INSERT — values bound with `?`. `INSERT OR IGNORE INTO backup_shape (id, shape) VALUES (1, ?)`
- `worker/room-backup.ts:60` SELECT — fixed text, no value from the request. `SELECT shape FROM backup_shape WHERE id = 1`
- `worker/room-backup.ts:63` SELECT — values bound with `?`. `SELECT key, value, rev FROM backup_items WHERE key = ?`
- `worker/room-backup.ts:65` SELECT — fixed text, no value from the request. `SELECT count(*) AS n, coalesce(sum(length(CAST(key AS BLOB)) + coalesce(length(CAST(value AS BLOB)), 0)), 0) AS bytes FROM backup_items`
- `worker/room-backup.ts:67` SELECT — fixed text, no value from the request. `SELECT coalesce(max(rev), 0) AS rev FROM backup_items`
- `worker/room-backup.ts:75` INSERT — values bound with `?`. `INSERT INTO backup_items (key, kind, value, rev) VALUES (?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET kind = excluded.kind, value = excluded.`
- `worker/room-backup.ts:86` SELECT — values bound with `?`. `SELECT key, value, rev FROM backup_items WHERE rev > ? ORDER BY rev`
- `worker/room-backup.ts:89` SELECT — fixed text, no value from the request. `SELECT kind, count(*) AS n FROM backup_items WHERE value IS NOT NULL GROUP BY kind`
- `worker/room-chat.ts:20` PRAGMA — name spliced in (`table`) is a fixed constant or checked against a fixed allow-list before the call. `PRAGMA table_info("${table}")`
- `worker/room-chat.ts:24` ALTER — name spliced in (`table`, `name`, `type`) is a fixed constant or checked against a fixed allow-list before the call. `ALTER TABLE "${table}" ADD COLUMN "${name}" ${type}`
- `worker/room-chat.ts:30` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS messages ( seq INTEGER PRIMARY KEY AUTOINCREMENT, msg_id TEXT NOT NULL, author TEXT NOT NULL, author_name TEXT NO`
- `worker/room-chat.ts:63` SELECT — fixed text, no value from the request. `SELECT 1 FROM meta WHERE id = 1`
- `worker/room-chat.ts:64` INSERT — values bound with `?`. `INSERT INTO meta (id, kind, name, created_by, created_at) VALUES (1, 'dm', '', ?, ?)`
- `worker/room-chat.ts:66` INSERT — values bound with `?`. `INSERT INTO members (user_id, role, state, joined_at, changed_at, display_name) VALUES (?, 'member', 'active', ?, ?, ?)`
- `worker/room-chat.ts:74` SELECT — values bound with `?`. `SELECT * FROM (SELECT * FROM messages WHERE seq > ? ORDER BY seq DESC LIMIT ?) ORDER BY seq`
- `worker/room-chat.ts:89` SELECT — values bound with `?`. `SELECT * FROM messages WHERE author = ? AND (msg_id = ? OR (ref = ? AND kind = ?)) ORDER BY seq LIMIT 1`
- `worker/room-chat.ts:91` SELECT — fixed text, no value from the request. `SELECT user_id, display_name FROM members WHERE state = 'active'`
- `worker/room-chat.ts:95` SELECT — values bound with `?`. `SELECT 1 FROM messages WHERE author = ? AND kind = 'song' AND ref = ?`
- `worker/room-chat.ts:98` INSERT — values bound with `?`. `INSERT INTO messages (msg_id, author, author_name, body, created_at, kind, ref, mentions) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
- `worker/room-export.ts:55` SELECT — fixed text, no value from the request. `SELECT song_id, share_id, song FROM band_songs ORDER BY shared_at, song_id`
- `worker/room-export.ts:59` SELECT — fixed text, no value from the request. `SELECT setlist_id, share_id, name, song_ids, tags FROM band_setlists ORDER BY shared_at, setlist_id`
- `worker/room-export.ts:117` CALL — SQL text is the variable `query`, and every caller passes a fixed string. `query`
- `worker/room-gig.ts:57` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS gigs ( gig_id TEXT PRIMARY KEY, setlist_id TEXT NOT NULL, name TEXT NOT NULL, date TEXT NOT NULL, song_order TEXT`
- `worker/room-gig.ts:64` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS pack_receipts (gig_id TEXT NOT NULL, user_id TEXT NOT NULL, pack_rev INTEGER NOT NULL, at INTEGER NOT NULL, PRIMA`
- `worker/room-gig.ts:65` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS gig_ops (gig_id TEXT NOT NULL, op_id TEXT NOT NULL, rev INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (gig_i`
- `worker/room-gig.ts:90` UPDATE — values bound with `?`. `UPDATE gigs SET status = 'ended', ended_at = ? WHERE gig_id = ?`
- `worker/room-gig.ts:94` UPDATE — values bound with `?`. `UPDATE gigs SET status = 'live', started_at = ? WHERE gig_id = ?`
- `worker/room-gig.ts:98` SELECT — values bound with `?`. `SELECT * FROM gigs WHERE gig_id = ?`
- `worker/room-gig.ts:99` SELECT — fixed text, no value from the request. `SELECT * FROM gigs WHERE state IS NOT NULL AND status != 'ended'`
- `worker/room-gig.ts:102` SELECT — fixed text, no value from the request. `SELECT user_id FROM members WHERE state = 'active'`
- `worker/room-gig.ts:103` SELECT — values bound with `?`. `SELECT 1 FROM members WHERE user_id = ? AND state = 'active' AND role = 'admin'`
- `worker/room-gig.ts:108` SELECT — fixed text, no value from the request. `SELECT user_id, display_name FROM members WHERE state = 'active'`
- `worker/room-gig.ts:137` SELECT — values bound with `?`. `SELECT user_id, pack_rev, at FROM pack_receipts WHERE gig_id = ? ORDER BY at, user_id`
- `worker/room-gig.ts:183` UPDATE — values bound with `?`. `UPDATE gigs SET lineup = ?, leader = ?, backup = ?, route = ?, rev = rev + 1, secret_rev = secret_rev + ? WHERE gig_id = ?`
- `worker/room-gig.ts:218` SELECT — values bound with `?`. `SELECT song_ids FROM band_setlists WHERE setlist_id = ?`
- `worker/room-gig.ts:223` INSERT — fixed text, no value from the request. `INSERT INTO gigs (gig_id, setlist_id, name, date, song_order, lineup, leader, backup, route, epoch, rev, state, status, started_at, ended_at`
- `worker/room-gig.ts:251` SELECT — fixed text, no value from the request. `SELECT * FROM gigs`
- `worker/room-gig.ts:259` CALL — SQL text is the variable `query`, and every caller passes a fixed string. `query`
- `worker/room-gig.ts:298` UPDATE — values bound with `?`. `UPDATE gigs SET song_order = ?, rev = rev + 1 WHERE gig_id = ?`
- `worker/room-gig.ts:315` SELECT — values bound with `?`. `SELECT song FROM band_songs WHERE song_id = ?`
- `worker/room-gig.ts:319` INSERT — values bound with `?`. `INSERT INTO pack_receipts (gig_id, user_id, pack_rev, at) VALUES (?, ?, ?, ?) ON CONFLICT (gig_id, user_id) DO UPDATE SET pack_rev = exclude`
- `worker/room-gig.ts:350` SELECT — values bound with `?`. `SELECT user_id, pack_rev, at FROM pack_receipts WHERE gig_id = ?`
- `worker/room-gig.ts:353` SELECT — values bound with `?`. `SELECT user_id FROM members WHERE state = ? AND role = ?`
- `worker/room-gig.ts:366` UPDATE — values bound with `?`. `UPDATE gigs SET status = 'ended', ended_at = ? WHERE gig_id = ?`
- `worker/room-gig.ts:378` SELECT — fixed text, no value from the request. `SELECT * FROM gigs WHERE status != 'ended'`
- `worker/room-guest.ts:67` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS guest_passes ( pass_id TEXT PRIMARY KEY, gig_id TEXT NOT NULL, name TEXT NOT NULL, created_by TEXT NOT NULL, expi`
- `worker/room-guest.ts:75` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS guest_gigs (user_id TEXT NOT NULL, band_id TEXT NOT NULL, gig_id TEXT NOT NULL, PRIMARY KEY (user_id, gig_id))`
- `worker/room-guest.ts:78` SELECT — values bound with `?`. `SELECT band_id, gig_id FROM guest_gigs WHERE user_id = ?`
- `worker/room-guest.ts:81` SELECT — values bound with `?`. `SELECT status FROM gigs WHERE gig_id = ?`
- `worker/room-guest.ts:89` SELECT — values bound with `?`. `SELECT * FROM guest_passes WHERE claimed_by = ?`
- `worker/room-guest.ts:132` SELECT — values bound with `?`. `SELECT 1 FROM guest_passes WHERE claimed_by = ? LIMIT 1`
- `worker/room-guest.ts:146` SELECT — values bound with `?`. `SELECT * FROM guest_passes WHERE pass_id = ?`
- `worker/room-guest.ts:147` SELECT — values bound with `?`. `SELECT name, status FROM gigs WHERE gig_id = ?`
- `worker/room-guest.ts:175` INSERT — fixed text, no value from the request. `INSERT INTO guest_passes (pass_id, gig_id, name, created_by, expires_at, revoked, code_id, claimed_by, can_see_chat, can_see_setlists) VALUE`
- `worker/room-guest.ts:193` SELECT — values bound with `?`. `SELECT * FROM guest_passes WHERE gig_id = ? ORDER BY expires_at, rowid`
- `worker/room-guest.ts:205` UPDATE — values bound with `?`. `UPDATE guest_passes SET revoked = 1 WHERE pass_id = ?`
- `worker/room-guest.ts:206` UPDATE — values bound with `?`. `UPDATE gigs SET secret_rev = secret_rev + 1, rev = rev + 1 WHERE gig_id = ?`
- `worker/room-guest.ts:220` UPDATE — values bound with `?`. `UPDATE guest_passes SET claimed_by = ? WHERE pass_id = ? AND claimed_by IS NULL`
- `worker/room-guest.ts:269` UPDATE — values bound with `?`. `UPDATE codes SET stopped_at = coalesce(stopped_at, ?) WHERE code_id = ?`
- `worker/room-guest.ts:283` INSERT — values bound with `?`. `INSERT OR IGNORE INTO guest_gigs (user_id, band_id, gig_id) VALUES (?, ?, ?)`
- `worker/room-library.ts:25` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS shares (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, parent_id TEXT, choice TEXT NOT NULL)`
- `worker/room-library.ts:26` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS band_songs ( song_id TEXT PRIMARY KEY, share_id TEXT NOT NULL, song TEXT NOT NULL, print TEXT NOT NULL, shared_by`
- `worker/room-library.ts:30` CREATE — fixed text, no value from the request. `CREATE INDEX IF NOT EXISTS band_songs_by_print ON band_songs (print)`
- `worker/room-library.ts:31` CREATE — fixed text, no value from the request. `CREATE UNIQUE INDEX IF NOT EXISTS band_songs_by_sent ON band_songs (shared_by, sent_id)`
- `worker/room-library.ts:32` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS band_setlists ( setlist_id TEXT PRIMARY KEY, share_id TEXT NOT NULL, name TEXT NOT NULL, song_ids TEXT NOT NULL, `
- `worker/room-library.ts:36` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS song_copies (copy_id TEXT PRIMARY KEY, print TEXT NOT NULL)`
- `worker/room-library.ts:37` CREATE — fixed text, no value from the request. `CREATE INDEX IF NOT EXISTS song_copies_by_print ON song_copies (print)`
- `worker/room-library.ts:38` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS setlist_sends (share_id TEXT PRIMARY KEY, name TEXT NOT NULL, songs TEXT NOT NULL, created_at INTEGER NOT NULL)`
- `worker/room-library.ts:45` SELECT — values bound with `?`. `SELECT * FROM shares WHERE id = ?`
- `worker/room-library.ts:63` INSERT — values bound with `?`. `INSERT OR IGNORE INTO shares (id, owner_id, parent_id, choice) VALUES (?, ?, ?, ?)`
- `worker/room-library.ts:102` SELECT — fixed text, no value from the request. `SELECT user_id, display_name FROM members`
- `worker/room-library.ts:121` SELECT — values bound with `?`. `SELECT * FROM band_songs WHERE song_id = ?`
- `worker/room-library.ts:122` SELECT — values bound with `?`. `SELECT * FROM band_setlists WHERE setlist_id = ?`
- `worker/room-library.ts:152` SELECT — fixed text, no value from the request. `SELECT * FROM band_songs ORDER BY shared_at, song_id`
- `worker/room-library.ts:156` SELECT — fixed text, no value from the request. `SELECT * FROM band_setlists ORDER BY shared_at, setlist_id`
- `worker/room-library.ts:168` SELECT — values bound with `?`. `SELECT * FROM band_songs WHERE shared_by = ? AND sent_id = ?`
- `worker/room-library.ts:172` INSERT — values bound with `?`. `INSERT INTO band_songs (song_id, share_id, song, print, shared_by, local_id, shared_at, updated_by, updated_at, rev, sent_id) VALUES (?, ?, `
- `worker/room-library.ts:193` INSERT — fixed text, no value from the request. `INSERT INTO band_setlists (setlist_id, share_id, name, song_ids, tags, shared_by, local_id, shared_at, updated_by, updated_at, rev) VALUES (`
- `worker/room-library.ts:213` UPDATE — values bound with `?`. `UPDATE band_songs SET song = ?, print = ?, updated_by = ?, updated_at = ?, rev = rev + 1 WHERE song_id = ?`
- `worker/room-library.ts:221` UPDATE — values bound with `?`. `UPDATE band_setlists SET name = ?, song_ids = ?, tags = ?, updated_by = ?, updated_at = ?, rev = rev + 1 WHERE setlist_id = ?`
- `worker/room-library.ts:253` SELECT — values bound with `?`. `SELECT 1 FROM band_songs WHERE print = ? LIMIT 1`
- `worker/room-library.ts:258` SELECT — values bound with `?`. `SELECT * FROM band_songs WHERE print = ? AND song_id IS NOT ? AND (? IS NULL OR shared_by = ? OR share_id IN (SELECT value FROM json_each(?)`
- `worker/room-library.ts:296` INSERT — values bound with `?`. `INSERT OR IGNORE INTO song_copies (copy_id, print) VALUES (?, ?)`
- `worker/room-library.ts:307` INSERT — values bound with `?`. `INSERT INTO setlist_sends (share_id, name, songs, created_at) VALUES (?, ?, ?, ?)`
- `worker/room-library.ts:312` SELECT — values bound with `?`. `SELECT name, songs FROM setlist_sends WHERE share_id = ?`
- `worker/room-library.ts:344` SELECT — values bound with `?`. `SELECT print FROM song_copies WHERE copy_id = ?`
- `worker/room-library.ts:347` SELECT — values bound with `?`. `SELECT copy_id FROM song_copies WHERE print = ?`
- `worker/room-library.ts:351` SELECT — fixed text, no value from the request. `SELECT id FROM shares`
- `worker/room-members.ts:18` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS meta ( id INTEGER PRIMARY KEY CHECK (id = 1), kind TEXT NOT NULL, name TEXT NOT NULL, created_by TEXT NOT NULL, c`
- `worker/room-members.ts:26` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS members ( user_id TEXT PRIMARY KEY, role TEXT NOT NULL, state TEXT NOT NULL, joined_at INTEGER NOT NULL, changed_`
- `worker/room-members.ts:37` SELECT — fixed text, no value from the request. `SELECT * FROM meta WHERE id = 1`
- `worker/room-members.ts:38` SELECT — values bound with `?`. `SELECT * FROM members WHERE user_id = ?`
- `worker/room-members.ts:39` SELECT — fixed text, no value from the request. `SELECT count(*) AS n FROM members WHERE state = 'active' AND role = 'admin'`
- `worker/room-members.ts:90` SELECT — fixed text, no value from the request. `SELECT * FROM members WHERE state = 'active' ORDER BY role = 'admin' DESC, display_name COLLATE NOCASE, user_id`
- `worker/room-members.ts:97` UPDATE — values bound with `?`. `UPDATE members SET state = ?, changed_at = ? WHERE user_id = ?`
- `worker/room-members.ts:104` INSERT — values bound with `?`. `INSERT INTO meta (id, kind, name, created_by, created_at) VALUES (1, 'band', ?, ?, ?)`
- `worker/room-members.ts:105` INSERT — values bound with `?`. `INSERT INTO members (user_id, role, state, joined_at, changed_at, display_name) VALUES (?, 'admin', 'active', ?, ?, ?)`
- `worker/room-members.ts:113` SELECT — fixed text, no value from the request. `SELECT count(*) AS n FROM members WHERE state = 'active'`
- `worker/room-members.ts:133` INSERT — values bound with `?`. `INSERT INTO members (user_id, role, state, joined_at, changed_at, display_name) VALUES (?1, 'member', 'active', ?2, ?2, ?3) ON CONFLICT (use`
- `worker/room-members.ts:146` UPDATE — values bound with `?`. `UPDATE members SET role = 'admin' WHERE user_id = ?`
- `worker/room-members.ts:160` SELECT — values bound with `?`. `SELECT count(*) AS n FROM members WHERE state = 'active' AND user_id != ?`
- `worker/room-members.ts:171` UPDATE — values bound with `?`. `UPDATE meta SET scroll_with_leader = ? WHERE id = 1`
- `worker/room-members.ts:186` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS band_rooms ( user_id TEXT NOT NULL, room_id TEXT NOT NULL, PRIMARY KEY (user_id, room_id) )`
- `worker/room-members.ts:217` SELECT — values bound with `?`. `SELECT room_id FROM band_rooms WHERE user_id = ?`
- `worker/room-members.ts:221` INSERT — values bound with `?`. `INSERT OR IGNORE INTO band_rooms (user_id, room_id) VALUES (?, ?)`
- `worker/room-members.ts:226` DELETE — values bound with `?`. `DELETE FROM band_rooms WHERE user_id = ? AND room_id = ?`
- `worker/room-members.ts:292` UPDATE — values bound with `?`. `UPDATE codes SET stopped_at = ? WHERE kind = 'band' AND target_id = ? AND stopped_at IS NULL AND expires_at > ?`
- `worker/room-notes.ts:22` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS song_notes ( note_id TEXT PRIMARY KEY, song_id TEXT NOT NULL, author TEXT NOT NULL, author_name TEXT NOT NULL, bo`
- `worker/room-notes.ts:26` CREATE — fixed text, no value from the request. `CREATE INDEX IF NOT EXISTS song_notes_by_song ON song_notes (song_id, created_at)`
- `worker/room-notes.ts:30` SELECT — values bound with `?`. `SELECT * FROM song_notes WHERE note_id = ?`
- `worker/room-notes.ts:34` SELECT — values bound with `?`. `SELECT song FROM band_songs WHERE song_id = ?`
- `worker/room-notes.ts:45` SELECT — values bound with `?`. `SELECT * FROM song_notes WHERE song_id = ? AND deleted_at IS NULL ORDER BY created_at DESC, rowid DESC`
- `worker/room-notes.ts:61` INSERT — values bound with `?`. `INSERT INTO song_notes (note_id, song_id, author, author_name, body, created_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, NULL)`
- `worker/room-notes.ts:79` UPDATE — values bound with `?`. `UPDATE song_notes SET deleted_at = ? WHERE note_id = ? AND deleted_at IS NULL`
- `worker/room-notes.ts:87` SELECT — fixed text, no value from the request. `SELECT * FROM song_notes WHERE deleted_at IS NULL AND song_id IN (SELECT song_id FROM band_songs) ORDER BY created_at, rowid`
- `worker/room-notes.ts:97` INSERT — values bound with `?`. `INSERT OR IGNORE INTO song_notes (note_id, song_id, author, author_name, body, created_at, deleted_at, moved_from) VALUES (?, ?, ?, ?, ?, ?,`
- `worker/room-relay.ts:49` SELECT — values bound with `?`. `SELECT leader, lineup, status, state FROM gigs WHERE gig_id = ?`
- `worker/room-relay.ts:80` SELECT — values bound with `?`. `SELECT 1 FROM gig_ops WHERE gig_id = ? AND op_id = ?`
- `worker/room-relay.ts:81` INSERT — values bound with `?`. `INSERT INTO gig_ops (gig_id, op_id, rev, at) VALUES (?, ?, ?, ?)`
- `worker/room-relay.ts:82` DELETE — values bound with `?`. `DELETE FROM gig_ops WHERE gig_id = ? AND rowid NOT IN (SELECT rowid FROM gig_ops WHERE gig_id = ? ORDER BY rowid DESC LIMIT ?)`
- `worker/room-relay.ts:84` UPDATE — values bound with `?`. `UPDATE gigs SET state = ?, epoch = ? WHERE gig_id = ?`
- `worker/room-sync-log.ts:12` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS sync_runs (run_id TEXT PRIMARY KEY, started_by TEXT NOT NULL, start_at INTEGER NOT NULL, ends_at INTEGER NOT NULL`
- `worker/room-sync-log.ts:13` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS sync_log ( run_id TEXT NOT NULL, user_id TEXT NOT NULL, beat INTEGER NOT NULL, route TEXT NOT NULL, carrier TEXT `
- `worker/room-sync-log.ts:29` SELECT — fixed text, no value from the request. `SELECT * FROM sync_runs ORDER BY start_at DESC LIMIT 1`
- `worker/room-sync-log.ts:43` INSERT — values bound with `?`. `INSERT INTO sync_runs (run_id, started_by, start_at, ends_at) VALUES (?, ?, ?, ?)`
- `worker/room-sync-log.ts:56` SELECT — values bound with `?`. `SELECT * FROM sync_runs WHERE run_id = ?`
- `worker/room-sync-log.ts:62` INSERT — name spliced in (`COLUMNS`) is a fixed constant or checked against a fixed allow-list before the call. `INSERT OR IGNORE INTO sync_log (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING beat`
- `worker/room-sync-log.ts:72` SELECT — name spliced in (`COLUMNS`) is a fixed constant or checked against a fixed allow-list before the call. `SELECT ${COLUMNS} FROM sync_log WHERE run_id = ? ORDER BY user_id, beat`
- `worker/room.ts:92` CREATE — fixed text, no value from the request. `CREATE TABLE IF NOT EXISTS session_floors (user_id TEXT PRIMARY KEY, version INTEGER NOT NULL)`
- `worker/room.ts:104` SELECT — values bound with `?`. `SELECT version FROM session_floors WHERE user_id = ?`
- `worker/room.ts:128` INSERT — values bound with `?`. `INSERT INTO session_floors (user_id, version) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET version = max(version, excluded.version)`
- `worker/room.ts:399` SELECT — fixed text, no value from the request. `SELECT 1 FROM meta`


The phone (`src/`) and the Pages functions (`functions/`) have no SQL calls. Count above: 198 Worker sites.

STATUS: audit written, no app code changed
BRANCH: cook/prelaunch-audit-20261130
FILES: docs/review-20261130/PRELAUNCH-AUDIT.md
FINDINGS: 3 high, 2 medium, 1 low
GAPS: Cloudflare dashboard and Pages analytics were not queried, so an edge-injected script would not show in this tree. The Miniflare half of scripts/check-sql-audit.ts was not run.
NEXT: Age check on the create routes, a real contact on the served privacy page, and a way to delete one stored chart.
