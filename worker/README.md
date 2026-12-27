# mls-rooms Worker

The `mls-rooms` Worker serves `/api/*` for the app. It holds two Durable Object classes, both SQLite-backed and both on the Workers Free plan:

- `Directory` holds accounts, friends and codes. It has no routes until cook C8.
- `Room` is one object per band, DM or personal room. Phones connect to it over a WebSocket.

The Pages site forwards `/api/*` to this Worker through `functions/api/[[path]].ts`. The Pages project needs one service binding, `API`, pointing at the Worker `mls-rooms`. Set it in the Pages project settings under Bindings. The site and the API share one origin, so the sign-in cookie works with no CORS.

## Routes

| Route | Answer |
|---|---|
| `GET /api/health` | `200 {"ok":true}` |
| `GET /api/rooms/:id` | `{"room": id, "peers": n}`. The id is 1 to 64 of `A-Z a-z 0-9 _ -`. |
| `GET /api/rooms/:id` with `Upgrade: websocket` | Joins the room's socket |

## Room socket messages

On connect the room sends `{"kind":"hello","you":peerId,"peers":[...]}`. `peers` lists the ids already in the room.

A phone sends `{"kind":"intro"|"ping"|"pong","to":peerId,"body":...}`. The room passes it to that peer as `{"kind",...,"from":peerId,"body","rx","tx"}`. `rx` is the room's clock when the message came in and `tx` is when it went out, in milliseconds since 1970. Workers only advance the clock between I/O, so the two are usually equal. An introduction carries WebRTC offers and answers. A clock ping goes follower to room to leader and comes back as a pong (PLAN.md 7.6).

A message the room can't read gets `{"kind":"error","error":"bad-message"}`. One addressed to a peer who isn't in the room gets `{"kind":"error","error":"no-peer","to":peerId}`.

Each chat message a band or DM room stores goes to every socket in the room as `{"kind":"message","message":{seq, msgId, fromId, fromName, text, at}}`.

## Chat routes (C12)

The Directory answers these and calls the room. A band room checks its own members. For a DM, the Directory first checks the two people are friends, or both still in one band, and that neither blocked the other, before every read and post.

| Route | Answer |
|---|---|
| `GET /api/chat` | `{chats: [{roomId, kind, title, lastSeq, lastReadSeq, mutedUntil, preview, lastAt}]}`, newest first. A band is listed from the moment you join it. |
| `POST /api/chat/dm` `{userId}` | `{roomId, title}`: the one DM room for you and that person, made on first ask. `403 not-friends` otherwise. |
| `POST /api/chat/open` `{roomId, after?}` | `{messages}` with `seq` above `after`, oldest first, at most 500 |
| `POST /api/chat/send` `{roomId, msgId, text}` | `{message}`. `msgId` is 8 to 64 of `A-Z a-z 0-9 _ -`, made on the phone; the same id again from the same author returns the stored message and stores nothing. `text` is 1 to 2000 characters. |
| `POST /api/chat/read` `{roomId, seq}` | Moves your last read message up to `seq` |
| `POST /api/chat/mute` `{roomId, mutedUntil}` | A time in milliseconds, `9007199254740991` for always, or `null` to unmute |

A removed member's open socket closes with code 4403 and their chat calls answer `403 not-a-member`.

## Config and handoff

`wrangler.jsonc` has no account id, domain or email. Wrangler takes the account from your login or `CLOUDFLARE_ACCOUNT_ID`. `env.test` is Terry's test account and `env.production` is Brian's. Each holds the same vars, empty until the owner fills them in:

| Var | What |
|---|---|
| `APP_ORIGIN` | The site's origin |
| `RP_ID`, `RP_NAME` | Passkey relying-party id (the site's domain) and name |
| `GOOGLE_ISSUER` | Where Google sign-in is found by OIDC discovery, `https://accounts.google.com` in both envs. Checks and local dev point it at the mock issuer. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_REDIRECT_URI` | Google sign-in client and its callback address, `<APP_ORIGIN>/api/auth/google/callback`. While `GOOGLE_CLIENT_ID` is empty the app hides Continue with Google. |
| `PRIVACY_CONTACT` | Contact address on the privacy page |
| `MAIL_FROM` | Who a mail comes from, `Name <address>`. The mails call the app by that name. The address's domain must be verified at Resend. |
| `MAIL_API_URL` | Where a mail is sent, Resend's send-email address. Checks point it at `scripts/mock-resend.ts`. |
| `CF_ACCOUNT_ID` | Cloudflare account id |
| `TURN_KEY_ID` | Cloudflare Realtime TURN key id |
| `MY_SONGS_PER_ACCOUNT` | `1` keeps My Songs per account; the test and production configs set it to `1` (Terry, Dec 13 2026). Empty keeps My Songs per phone. |
| `ACCOUNT_REQUIRED` | `1` walls a phone with no account, no live guest pass and no guest invite behind the sign-in screen, which has no close. It is on: the `test` and `production` configs declare it `1` (cook signin-wall-on, Terry's go, Dec 18 2026); the top-level config leaves it unset. Empty or `0` keeps today's signed-out app, and stays the off-switch until cook signin-wall-cleanup. A Worker reaches the wall only when it is deployed (Live is Terry's deploy). With it on, `PREVIEW_OPEN_ACCESS` `1` no longer lets a signed-out phone in: the wall comes first. To put a Preview back to open access, deploy it with `--var ACCOUNT_REQUIRED:0` as well as `--var PREVIEW_OPEN_ACCESS:1`. `GET /api/auth/config` and the `401` of `GET /api/me` carry it as `accountRequired`; the phone keeps the last answer in `leadSheetsAccountRequired`. Deploy the Worker before the phone build, or with it: a brand-new phone that meets an older Worker gets no answer and is walled. |

Secrets go in with `wrangler secret put NAME --env production`, never in a file: `SESSION_SECRET`, `PASSWORD_PEPPER`, `CODE_SIGNING_KEY`, `GOOGLE_CLIENT_SECRET`, `RESEND_API_KEY`, `TURN_API_TOKEN`, `CF_ANALYTICS_TOKEN`.

`npm run check:portable` fails on a hard-coded account id, `workers.dev` or `pages.dev` host, email, literal origin, relying-party id, `/My-Lead-Sheet/` path, or Terry or GBA string in `src`, `worker`, `functions`, `public`, the workflows or the root config files. Markdown files are skipped. Real values are allowed only in the `env.*.vars` slots of `wrangler.jsonc`, and a Terry or GBA string is refused even there.

## Sign-in routes

The Directory answers every `/api/auth/*` and `/api/me*` route. Besides the passkey routes (C8):

| Route | Answer |
|---|---|
| `GET /api/auth/config` | `{"google":bool,"password":bool,"email":bool,"accountRequired":bool}`: whether this server has a Google client, a `PASSWORD_PEPPER`, everything sign-up by email needs (below), and `ACCOUNT_REQUIRED` "1". The app hides a way the server can't do. |
| `POST /api/auth/google/start` `{intent:"sign-in"\|"link", name?}` | `{url}` to send the phone to Google, and a 10-minute `mls_google` cookie that ties the flow to this browser |
| `GET /api/auth/google/callback` | Trades the code (with the PKCE verifier) for an ID token, checks signature, issuer, audience, expiry and nonce, then redirects to `<APP_ORIGIN>/?google=new\|in\|linked` or `?google=<refusal>` |
| `POST /api/auth/password/salt` `{handle}` | `{salt}`. `handle` is what was typed, an @name or an email address. A name with no password gets a made-up salt of the same shape. |
| `POST /api/auth/password/create` `{name, handle, salt, key}` | A new account with that @name, and its 8 backup codes |
| `POST /api/auth/password/sign-in` `{handle, key}` | Signs in, by @name or email address in `handle`. A wrong try is `401 wrong-password`, and a wait is `429 wait` with `waitMs`. |
| `POST /api/me/password` `{salt, key}` | Sets or changes the password and signs out every other phone |
| `POST /api/me/remove-google`, `POST /api/me/remove-password` | Removes that way, refused while it is the last one |

`key` is the phone's PBKDF2-SHA256 result (600,000 rounds, 32 bytes). The Directory stores only `HMAC-SHA256(PASSWORD_PEPPER, key)`. After 5 wrong tries on one typed name (an account's @name and its email address count apart) the next try waits 1, then 5, 15 and at most 60 minutes, and a right password resets it. 30 wrong tries from one address in 10 minutes make that address wait 15 minutes. `PASSWORD_MINUTE_MS` shortens a minute for checks only.

### Sign-up, reset and adding an address by email

On when the Worker has `RESEND_API_KEY`, `MAIL_FROM`, `MAIL_API_URL` and `PASSWORD_PEPPER`. With any one missing, `GET /api/auth/config` says `"email":false` and every route here answers `503 not-configured` (the two under `/api/me` first refuse a phone that is not signed in). Setting `MAIL_FROM` empty turns it off again; accounts already made keep signing in by email.

| Route | Answer |
|---|---|
| `POST /api/auth/email/sign-up` `{name, handle, email, salt, key}` | `{ticket}`, and a 6-digit code by mail. No account exists until the code is typed. An address already on an account gets a notice by mail and the same answer, so the reply never tells. Refusals: `bad-name`, `bad-handle`, `handle-reserved`, `409 handle-taken`, `bad-email`, `bad-request`, `429 wait` with `waitMs`. |
| `POST /api/auth/email/confirm` `{ticket, code}` | Makes the account and signs in: `{account}`. A wrong, expired or used code, an unknown ticket, and an address taken meanwhile are all `401 wrong-code`. If the @name was taken meanwhile the account gets the next free numbered one. |
| `POST /api/auth/email/forgot` `{email}` | `{ticket}`, and an 8-digit code by mail when the address is on an account. An address on none gets no mail and the same answer. Refusals: `bad-email`, `429 wait` with `waitMs`. |
| `POST /api/auth/email/reset` `{ticket, code, salt, key}` | Sets the password and signs in: `{account}`. Every other phone is signed out and its room sockets close. The account's wrong-password waits and its other waiting codes end. Passkeys and Google stay, and an account with no password gains one. A wrong, expired or used code and an unknown ticket are all `401 wrong-code`. A missing or misshapen `salt` or `key` is `bad-request` and does not use a try. |
| `POST /api/me/email` `{email, currentKey?}` | `{ticket}`, and a 6-digit code by mail to an address the signed-in account wants to add or change to. It takes the proof a password change takes: `currentKey`, or with no password a sign-in in the last 10 minutes. Refusals: `401 wrong-password`, `403 reauth-needed`, `bad-email`, `429 wait`. An address already on an account, the caller's own included, gets the notice and the same answer. |
| `POST /api/me/email/confirm` `{ticket, code}` | Puts the address on the account in place of any earlier one: `{account}`. Only the account that asked can use the code; from another account it is `401 wrong-code` and is used up. The earlier address is free at once, and a reset code mailed to it stops working. |

A code works for 15 minutes, once, and only with the ticket of its own request. The fifth wrong try ends it. The Directory stores the SHA-256 of the ticket and an HMAC of the code, never either one. All these routes share one count of mails: one address can ask for mail once a minute, 5 times an hour and 10 times a day, and one network address 20 times an hour. A wrong code counts toward the 30 wrong tries a network address has. The reply does not wait for the mail service. A send that fails logs `mail-failed` and the status, nothing else. `EMAIL_MINUTE_MS` shortens a minute for checks only.

`npm run check:email-auth` and `npm run check:email-reset` run the real sender against `scripts/mock-resend.ts`, a local stand-in that never talks to Resend.

### Google without Brian's client

`scripts/mock-google.ts` is a local stand-in for Google with its own signing key. It never talks to Google. `npm run check:google` starts it for each run. For local dev, run `node --experimental-strip-types scripts/mock-google.ts`, then start the Worker with the `--var` flags it prints.

## Run it locally

`npm run check:api` type-checks the Worker and the Pages Function, starts the Worker under Miniflare with no saved state, and checks health, the Pages forwarding, a Room's answer, an introduction and a clock ping relayed between two sockets, room isolation, bad messages, and a socket leaving.

`npx wrangler dev --local -c worker/wrangler.jsonc` runs it by hand.

## Deploy

`wrangler deploy -c worker/wrangler.jsonc --env test` (or `--env production`). The first deploy runs migration `v1`, which creates both classes. Add later classes in a new migration tag. Never edit `v1`.
