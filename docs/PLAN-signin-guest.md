# Plan: required sign-in, asked song move, and no-account guests on a 7-day pass

Planning cook `signin-guest-plan-fable`, Dec 15 2026. Base: `origin/mls-int-20261113` at `106e0cd`.
Docs only. No app code, no check, no queue row changes with this plan.
Every file:line in this plan was read at `106e0cd`. Cook `session-end-keep-data` is changing `src/account.tsx`,
`src/App.tsx`, `src/backup.ts` and 12 check scripts right now, so each build cook greps again at its own start head.
In those three source files this plan names functions, not lines.

The brief asked for six sections. This plan keeps that order and adds one design section (4) between the guest
identity and the split table, because the wall and the asked move need a design the briefs can cite.
Section 10 lists every place this plan used its latitude and why.

## 0. Summary and decision map

What ships, in the order it lands:

1. **Checks first (tests only).** 146 of the 179 check scripts open the app and 35 of them never sign in. Three
   tests-only cooks give checks one shared way to start as a phone that signed in before, so they pass on today's
   app and on the walled app alike. Nothing in the product changes.
2. **Guests without an account (Worker, then phone).** The Worker learns a second kind of caller: a guest, proven by
   its own signed cookie, minted only when a live unclaimed pass is accepted. Every route stays closed to that cookie
   unless it is on a short list. Passes run a flat 7 days from accepting. The phone accepts an invite with no sign-in,
   shows only that gig, reminds at 1 day and 1 hour, and ends at 7 days.
3. **The wall, shipped dark.** A phone with no account and no guest pass sees the sign-in screen and cannot close it.
   It ships behind one Worker setting, `ACCOUNT_REQUIRED`, off by default, so the old signed-out checks stay green
   while four cooks convert them in groups. A new sign-up on a phone that holds no-account songs asks before moving
   them.
4. **Turn it on, then remove the switch.** One config cook turns the setting on for test and production (the deploy
   stays Terry's). Two cleanup cooks then delete the switch and the signed-out screens nothing can reach.

17 build cooks, 17 briefs in `docs/cooks/signin-*.md`. Eleven open questions are in section 9. Five of them hold a
cook (Q1, Q2, Q7, Q9, Q10); none holds the first four cooks, which can start now.

### Decision map

| # | Terry's decision (Dec 15 2026) | Plan section | Cook that builds it |
|---|---|---|---|
| 1 | Owners and members must have an account and be signed in; no-account Guest mode goes; first open needs a signal, later opens work offline | 4.1, 4.2, 2 | `signin-wall`, the four `signin-flip-*` cooks, `signin-wall-on`, `signin-wall-cleanup`, `signin-screens-cleanup`; checks made ready by `signin-checks-helpers`, `signin-checks-start-a`, `signin-checks-start-b` |
| 2 | A session that ends keeps all data and routes to sign-in once online; no "signed out" notice | 4.1 | built by `session-end-keep-data` (not this plan); `signin-wall` reuses its cannot-close sheet and adds no notice |
| 3 | Guests do not create an account or sign in; they see only what was shared, for a flat 7 days from accepting; after that they create an account to get back in | 3, 4.4 | `signin-guest-identity`, `signin-guest-week`, `signin-guest-phone` |
| 4 | "1 day left" and "1 hour left" reminders, each with a nudge and a create-account button; in-app now, push costed apart | 4.5, 7 | `signin-guest-reminders`; push is in no brief |
| 5 | Existing no-account users with songs on the phone are asked before the songs move into the new account | 4.3 | `signin-move-songs` |
| 6 | Terry decides, no Brian check; overrides "No login wall up front" | 1.5 | no cook: the CLAUDE.md and SHARED-LESSONS wording in 1.5 is for Terry and CoS to apply |
| 7 | A pass runs the full 7 days from accepting even if its gig ends sooner | 3.5 | `signin-guest-week` |
| 8 | A guest who creates an account after the 7 days does not get the gig back; a new invite is needed | 3.6, 4.5 | `signin-guest-reminders` (the ended screen says so), `signin-guest-keep` (moves only a pass that is still live) |

## 1. Map

### 1.1 Knowns (read at 106e0cd)

- **Who the Worker knows.** One identity: an account. `signedIn(c)` (`worker/directory-http.ts:44-48`) reads the
  `mls_session` cookie (`worker/session.ts:42-51`) and throws `401 signed-out` otherwise. A room socket needs the same
  cookie (`worker/index.ts` `enterRoom`, `authorizeRoom` in `worker/directory-account.ts:519-523`).
- **Guests are accounts today.** `POST /api/guest/open` and `POST /api/guest/claim` both call `signedIn`
  (`worker/room-guest.ts:288-300`). A pass binds to `claimed_by`, an account id (`:35`, `:235`). The phone shows the
  pass sheet only with an account (`src/App.tsx`, the `guestPass && account ?` line in the render) and the invite
  effect opens the sign-in sheet first (`if (!account) return setAccountOpen(true)`). `check:guest` pins it:
  `scripts/check-guest.ts:264` "nobody joins as a guest signed out: there is no name-only path".
- **The Room never asks what kind of id it holds.** `passesHeld`, `guestIn`, `holdsLivePass`, `shutOut` and the socket
  tags take a `userId` string (`worker/room-guest.ts:94-139`, `worker/room-members.ts:45-60`). A guest id in that
  slot needs no Room change for reads. This is what makes section 3 small.
- **Pass length today.** The admin picks Tonight, One week or a date (`src/guest-pass.tsx` `passEnds`, `lastPickDay`);
  the Worker caps it with `PAST_GIG_MS`, `FLOOR_MS` and `latestPassEnd` (`worker/room-guest.ts:23-24`, `:172`,
  `:189` `pass-too-long`). A pass also ends when its gig ends (`stateOf`, `:90-91`; `usable`, `:167`).
- **The phone's account state.** `useAccount` in `src/account.tsx` keeps the account, the `leadSheetsSignedIn` mark
  and `owner`. A phone with a mark and no answer opens as that account from the phone (this is the offline open
  Decision 1 asks for, and it exists). A phone with no mark sends one background `GET /api/me` per launch.
- **No-account songs move silently today.** `backupOn` in `src/backup.ts` calls `arrive(account)`; any own song,
  setlist or song setting with no entry in `leadSheetsLeftBy` becomes the new account's and is uploaded by the first
  sync. `leave` marks only what an account leaves. Nothing asks. My Songs is per account on test and production
  (`MY_SONGS_PER_ACCOUNT` is "1" in `worker/wrangler.jsonc`).
- **No push.** `public/sw.js` has install, activate and fetch handlers only. A grep of `src`, `worker`, `public` and
  `functions` for `PushManager`, `Notification`, `vapid` and `pushsubscription` finds no file. `worker/wrangler.jsonc`
  has no `triggers` block.
- **Preview makes accounts with no sign-in.** `usePreviewEntry` in `src/account.tsx` and `POST /api/preview-enter`
  (`worker/directory-account.ts:426-432`) run only when `PREVIEW_OPEN_ACCESS` is "1" (empty in test and production).

### 1.2 Unknowns

| Unknown | How it gets answered |
|---|---|
| Whether every one of the 35 never-sign-in checks is green today when it starts as a returning phone | `signin-checks-helpers` and the two `signin-checks-start-*` cooks run each one; a red one is a REPIN-NEEDED stop, not a guess |
| Which checks rely on the silent song move | One names it (`check:my-songs-per-account` 271-329, section 4.3). Whether the other candidates do is found by running them: `signin-move-songs` stops on any red outside its list |
| Whether a guest who accepts in Safari and then adds the app to the Home Screen keeps the pass on an iPhone | Not knowable from code. iOS gives a Home Screen app its own cookies. Section 9 Q3 |
| How many phones on Live hold no-account songs | Not measurable: nothing on the server knows a phone with no account |
| Line numbers after `session-end-keep-data` merges | Each brief's Rule flips are given at 106e0cd with the grep that finds them again |

### 1.3 Done looks like

- A new phone, online: the sign-in screen, with sign in and create account, no close button. Offline: the same screen
  says it needs a connection and offers Try again.
- A phone that signed in before: opens offline from the phone, as today.
- A session that ends: `session-end-keep-data` behaviour, unchanged.
- A guest invite on a phone with no account: the pass sheet, Join, the gig. No sign-in screen at any step.
- The guest sees that gig and what its two switches open, nothing else, for 7 days from Join. At 1 day and at 1 hour
  left a line says so with a Create account button. After 7 days the gig is gone and the screen offers Create account.
- A person with songs made before the wall creates an account: the app asks before those songs become the account's.
- Every check is green with `ACCOUNT_REQUIRED` on, the switch is gone, and no signed-out app screen is left in `src/`.

### 1.4 Smallest version

The smallest set that delivers decisions 1, 3, 5 and 7 with every check green is 12 cooks: the three checks cooks,
`signin-guest-identity`, `signin-guest-week`, `signin-guest-phone`, `signin-wall`, `signin-move-songs` and the four
flip cooks. `signin-wall-on` is then the release step. Without `signin-guest-reminders` decision 4 is missing, and
without `signin-guest-keep` a guest who creates an account inside the 7 days has a pass the account cannot see
(section 9 Q2). `signin-wall-cleanup` only removes dead code.

### 1.5 Rule lines the new model changes (for Terry; this cook edits none of them)

| Where | Today | Proposed wording |
|---|---|---|
| CLAUDE.md, Must handle, "Signed out" | "Signed out: a visitor opening any link (band, friend, code, setlist) can sign in or close the sheet and continue. Never trapped." | "No account: a visitor opening a band, friend, code or setlist link sees the sign-in screen, which always offers both sign in and create account and keeps the link for after. A guest invite opens with no account. Never a dead end: every refusal names a next step (sign in, create an account, try again, or ask the band for a new invite)." |
| CLAUDE.md, repeat-mistake rule 2 | "A signed-out visitor trapped in the sign-in sheet after opening a link (bands-verify P2-1)." | "A visitor left with no way forward at the sign-in screen: no create-account path, an invite lost by signing in, or a guest invite sent to sign-in (bands-verify P2-1, reworded for required accounts, Dec 15 2026)." |
| CLAUDE.md, Top rule 6, second sentence | "A tapped `friend-link` or band link is pre-approved by the person who shared it, so it adds or joins with no confirm step." | Add: "A visitor with no account signs in or creates one first; the link is kept (`src/pending-invite.ts`) and then adds or joins with no confirm step." |
| CLAUDE.md, Top rule 4 | "Admin, member, removed member and guest are decided in the Worker (...)" | Add: "A guest has no account: the Worker knows them by its own signed guest cookie (`worker/guest-session.ts`) and a route is open to a guest only if it calls `caller(c)`." |
| CLAUDE.md, Current patterns, Worker route | "`signedIn(c)` ... gives the user or refuses." | Add: "`caller(c)` gives the account or the guest, for the few routes a guest pass opens. Default is `signedIn(c)`." |
| CLAUDE.md, Must handle, "Second phone or account switch" | "edits kept, nothing leaks between accounts." | Add: "A guest pass and an account on one phone: the guest's gig never shows under the account unless the pass was moved to it, and the account's songs never show to the guest." |
| SHARED-LESSONS (locked-decisions 2026-12-02) | "No login wall up front: what works signed out stays signed out." | Retire with a pointer: "Superseded Dec 15 2026 (Terry): owners and members must be signed in; only guest invites work with no account." |
| REVIEW.md, Always a P1 | "A sign-up or login wall added up front, or anything that worked signed out now needs sign-in." | "A guest invite that asks for sign-in, or a member or owner screen that opens with no account." |

## 2. Check fallout

### 2.1 What was measured, and how

`reports/signin-guest-plan-fable/measure-checks.mjs` reads every `scripts/check-*.ts` and greps it three ways. It is
read-only and each build cook can run it again at its own head:

```
node reports/signin-guest-plan-fable/measure-checks.mjs summary
node reports/signin-guest-plan-fable/measure-checks.mjs fallout      # the table below and Appendix A
node reports/signin-guest-plan-fable/measure-checks.mjs pins visitor # one pin kind: visitor, mark, cookie, close, helper, guest, preview
```

- **Opens the app** if it imports `./app-page.ts`, `./chrome.ts`, `./headless.ts` or `./metronome-page.ts`, starts its
  own Chrome (`process.env.CHROME` with `--headless`), imports `./fake-dom.ts`, or server-renders `App`.
- **Signs in** if any line matches one of: the sign-in screen (`signUp(`, `pick("Sign in")`, `Create an account`,
  `Sign in with `), the API (`passwordPlayer(`, `/api/auth/`, `new Phone(`), the mark (`leadSheetsSignedIn`), or
  Preview (`preview-enter`, `PREVIEW_OPEN_ACCESS`).

Result at 106e0cd (the script's `summary` line):

| Group | Checks | What the wall does to it |
|---|---|---|
| All check scripts | 179 | |
| Never open the app (Worker, model and file checks) | 33 | nothing |
| Open the app | 146 | |
| ... never sign in | 35 | all start on a phone with no mark, so the wall replaces the screen they test |
| ... sign in on the app's own sign-in screen | 76 | start signed out; 59 of them call `signUp(` or `pick("Sign in")`, which begins at Settings, a screen the wall covers |
| ... sign in only by API, cookie or mark | 35 | most seed the phone before the first load; each still has to be run |

The brief's "about 28" is the 28 never-sign-in checks that use the shared openers. The other 7 start Chrome
themselves (`check:chords`, `check:headers`), use the fake DOM (`check:bpm`, `check:learn`, `check:metronome`,
`check:teach`) or server-render the app (`check:screens`). Of the four fake-DOM checks only `check:teach` mounts
`App` (`scripts/check-teach.ts:16`); the other three mount single components and should need no change.

The grep is an upper bound, not a run. `check:file-urls` matches on a quoted string (`scripts/check-file-urls.ts:158`)
and may open no app screen at all. The checks cooks find that out by running each check, not by reading this table.

Signed-out cases inside checks that do sign in are a second, larger group: 65 checks contain the words "signed out"
(the CoS watch list, `briefs/signin-guest-plan-fable.checks.md`), and the `pins visitor` grep finds signed-out screen
words in 17 of them. Section 5 gives those to the four flip cooks by file and line.

### 2.2 The 35 checks that open the app and never sign in

| Check | Opens the app by | Signs in | Start | The grep line |
|---|---|---|---|---|
| check:bar | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-bar.ts:5 `import { openSite } from "./chrome.ts";` |
| check:beat-red | app-page | no | never signs in | 0 sign-in lines; opens at scripts/check-beat-red.ts:3 `import { settle } from "./app-page.ts";` |
| check:bpm | fake-dom | no | never signs in | 0 sign-in lines; opens at scripts/check-bpm.ts:6 `import { fakeDom, type FakeElement } from "./fake-dom.ts";` |
| check:build-once | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-build-once.ts:324 `const one = await withEnv({ MLS_BUILD_CACHE: undefined, VITE_GROOVIST_TEST: undefined }, () => chrome!.openSit` |
| check:chords | own Chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-chords.ts:12 `const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";` |
| check:delete-tap-through | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-delete-tap-through.ts:3 `import { openSite, type Site } from "./chrome.ts";` |
| check:edit-cleanup | app-page | no | never signs in | 0 sign-in lines; opens at scripts/check-edit-cleanup.ts:12 `import { appPage, settle } from "./app-page.ts";` |
| check:file-urls | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-file-urls.ts:158 `{ what: "a kept URL read as .pathname", source: ['const root = new URL("..", import.meta.url);', 'const site =` |
| check:headers | own Chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-headers.ts:11 `const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";` |
| check:heard | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-heard.ts:6 `import { openSite } from "./chrome.ts";` |
| check:learn-file | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-learn-file.ts:12 `import { openSite } from "./chrome.ts";` |
| check:learn | fake-dom | no | never signs in | 0 sign-in lines; opens at scripts/check-learn.ts:6 `import { fakeDom, type FakeElement } from "./fake-dom.ts";` |
| check:learned | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-learned.ts:6 `import { openSite } from "./chrome.ts";` |
| check:look-ahead | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-look-ahead.ts:5 `import { openSite } from "./chrome.ts";` |
| check:metronome | fake-dom | no | never signs in | 0 sign-in lines; opens at scripts/check-metronome.ts:6 `import { fakeDom, type FakeElement } from "./fake-dom.ts";` |
| check:offline | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-offline.ts:8 `import { openSite } from "./chrome.ts";` |
| check:privacy | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-privacy.ts:9 `import { openSite } from "./chrome.ts";` |
| check:screens | server render | no | never signs in | 0 sign-in lines; opens at scripts/check-screens.ts:24 `export const renderApp = () => renderToStaticMarkup(createElement(App));` |
| check:scroll-sync | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-scroll-sync.ts:20 `import { openSite } from "./chrome.ts";` |
| check:seed-and-labels | app-page | no | never signs in | 0 sign-in lines; opens at scripts/check-seed-and-labels.ts:7 `import { appPage, settle } from "./app-page.ts";` |
| check:setlist-song-length | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-setlist-song-length.ts:3 `import { openSite } from "./chrome.ts";` |
| check:settle | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-settle.ts:16 `import { openSite, type Site } from "./chrome.ts";` |
| check:sheet-double-tap | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-sheet-double-tap.ts:6 `import { openSite, type Site } from "./chrome.ts";` |
| check:sheet-keyboard-resize | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-sheet-keyboard-resize.ts:7 `import { openSite, type Site } from "./chrome.ts";` |
| check:song-start | app-page | no | never signs in | 0 sign-in lines; opens at scripts/check-song-start.ts:8 `import { appPage } from "./app-page.ts";` |
| check:teach-screen | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-teach-screen.ts:3 `import { openSite } from "./chrome.ts";` |
| check:teach | fake-dom | no | never signs in | 0 sign-in lines; opens at scripts/check-teach.ts:6 `import { fakeDom, type FakeElement } from "./fake-dom.ts";` |
| check:text-default | app-page | no | never signs in | 0 sign-in lines; opens at scripts/check-text-default.ts:6 `import { appPage, settle } from "./app-page.ts";` |
| check:theme-river-chip | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-theme-river-chip.ts:9 `import { openSite } from "./chrome.ts";` |
| check:theme-river | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-theme-river.ts:4 `import { openSite } from "./chrome.ts";` |
| check:ux-chords-only | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-ux-chords-only.ts:10 `import { openSite } from "./chrome.ts";` |
| check:ux-datamuse-fix | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-ux-datamuse-fix.ts:6 `import { openSite } from "./chrome.ts";` |
| check:ux-theme-tokens | chrome | no | never signs in | 0 sign-in lines; opens at scripts/check-ux-theme-tokens.ts:4 `import { openSite } from "./chrome.ts";` |
| check:version-pill | app-page | no | never signs in | 0 sign-in lines; opens at scripts/check-version-pill.ts:10 `import { appPage, settle } from "./app-page.ts";` |
| check:view-pill | app-page | no | never signs in | 0 sign-in lines; opens at scripts/check-view-pill.ts:7 `import { appPage } from "./app-page.ts";` |

The other 111 app-opening checks, each with its first sign-in line, are in Appendix A.

### 2.3 How a check reaches a signed-in start with no test-only door

A check may use only what a real phone can hold. Three roads, each one a real phone's state:

1. **A phone that signed in before, with no signal.** The check writes the `leadSheetsSignedIn` mark before the
   first load. `useAccount` then opens the app as that account from the phone; with no Worker behind a static site
   the launch `GET /api/me` gets no account answer and no 401, so nothing signs it out. This is Decision 1's "after
   that the app opens offline from the phone", the path every returning player uses in a dead spot. 44 check
   scripts already write or read this key (for example `scripts/check-stage.ts:151`,
   `scripts/check-headless-edit.ts:136`). This is the road for the 35.
2. **An account made through the API, then its cookie and mark on the phone.** `passwordPlayer` in
   `scripts/app-page.ts` signs up over HTTP; the check sets the session cookie with `Network.setCookie` and the mark.
   14 scripts do this today, each with its own copy (`scripts/check-backup.ts:522`, `scripts/check-guest.ts:508`,
   `scripts/check-links.ts:359`, `scripts/check-mirror.ts:202` and others).
3. **Through the sign-in screen, as a new player does.** `signUp` in `scripts/app-page.ts` taps Settings, Sign in,
   Create an account. Under the wall the sign-in screen is already open, so `signUp` must start from whichever of
   the two it finds. With that one change the 59 callers pass on both the old and the walled app.

What is not allowed: a query flag, a global, a build flag or a Worker route that exists only so a check can skip
sign-in. `ACCOUNT_REQUIRED` (section 4.2) is not such a door. It is the release lever for Live, it is read by the
real phone, and `signin-wall-cleanup` deletes it.

Three things differ for a check on road 1, so the checks cooks know what to look for: My Songs shows "+ Add a song"
instead of the "Sign in to add songs" line (one row of height); per-account keys (`leadSheetsSongTextSize`,
`leadSheetsPersonal`, drafts) are read under the seeded id; and the first paint waits for the launch `GET /api/me`
to fail, which is fast on a static site.

### 2.4 Tests-only cooks first: yes, three of them

The checks move before any product change, because then each move can be proven on today's app, one check at a
time, with nothing else in flight:

| Cook | What it does | Why it is safe alone |
|---|---|---|
| `signin-checks-helpers` | Adds `returningPhone` and a two-start `signUp` to `scripts/app-page.ts`, a harness-only `MLS_ACCOUNT_REQUIRED` pass-through to `startApi` in `scripts/api-session.ts`, and moves the 7 never-sign-in checks that use `app-page.ts` | Product untouched; every moved check is green before and after on the same head |
| `signin-checks-start-a` | Moves 14 never-sign-in checks that use `chrome.ts` | Same; one line per check plus whatever a changed first screen forces |
| `signin-checks-start-b` | Moves the last 7 `chrome.ts` checks, the 2 own-Chrome checks, `check:teach` and `check:screens`, and proves `check:bpm`, `check:learn`, `check:metronome` need nothing | Same |

The two `start` cooks touch different files and run in parallel once `signin-checks-helpers` has merged. They are
over 10 files each because each file gets the same small change; splitting further would only add merge rounds.
The 76 sign-in-screen checks need no edit of their own if the two-start `signUp` works; the flip cooks prove that
by running them with `MLS_ACCOUNT_REQUIRED=1`.

## 3. No-account guest identity

### 3.1 The choice: a second kind of caller, not a hidden account

A guest is a new principal the Directory can prove, with no `users` row, no @name, no sign-in method, no backup
and no friends. The alternative, a silent account like Preview's (`POST /api/preview-enter`), is rejected twice over:
Terry rejected guest accounts, and an account cookie passes `signedIn(c)` wherever it is called across the 85 routes, so every route would
then need a "but not a guest" check. With a separate cookie the default is closed: `signedIn(c)` never reads it.

The Room needs almost nothing new. It already treats the pass holder as an opaque id string (section 1.1), so a
guest id goes where an account id goes today: `guest_passes.claimed_by`, the `X-MLS-User` header, the socket tag.

### 3.2 The identity

| Part | Design |
|---|---|
| Guest id | `guest_` + 22 base64url characters (16 random bytes, `randomBytes` and `toBase64Url` from `worker/bytes.ts`), the shape of a pass id (`PASS_ID`, `worker/room-guest.ts:14`). It can never equal an account id (a 26-character ULID, `worker/directory-account.ts` `ulid`) |
| Where it lives | New Directory table `guests (guest_id TEXT PRIMARY KEY, version INTEGER NOT NULL, created_at INTEGER NOT NULL, last_pass_end INTEGER NOT NULL)`, created in the `Directory` constructor next to `createGuestIndex` |
| Cookie | `mls_guest` = `<guestId>.<version>.<issuedAt>.<signature>`. HMAC-SHA-256 with `SESSION_SECRET` over the text `guest:<guestId>.<version>.<issuedAt>`. The `guest:` prefix keeps it apart from a session (`userId.version.issuedAt`, `worker/session.ts`) and from a code (`code:...`, `worker/codes.ts:70`), so none of the three can pass as another |
| Cookie attributes | The session's: `Path=/; HttpOnly; Secure; SameSite=Lax`. `Max-Age` 8 days (the 7-day pass plus a day of clock slack). The pass end in the Room is what counts; the cookie only says who is asking |
| Code home | New `worker/guest-session.ts`: `signGuest`, `readGuest`, `guestCookie`, `CLEARED_GUEST_COOKIE`. It imports `cookieValue` and `hmacKey` from `worker/session.ts` (one copy, `check:one-copy`) |
| In a request | `Context` (`worker/directory-http.ts`) gains `guest: GuestSession \| null`, read once in `handleDirectoryRequest` beside `readSession` |
| The gate | New `caller(c)` in `worker/directory-http.ts`: the account when the session is current (a session always wins over a guest cookie on the same phone); else the guest when the cookie verifies and its `guests` row has the same `version`; else `401 signed-out`. It returns `{ id, name, kind: "account" \| "guest" }` |
| Claim token | The phone makes a random 22-character `claimKey`, stores it, and sends it with the claim. The Room keeps only its SHA-256 in a new `guest_passes.claim_key` column. A retry with the same key for the same pass gets the same guest id and a fresh cookie, so a claim whose answer was lost on a bad signal does not lock the guest out as `pass-claimed` |

### 3.3 Minting: only by accepting a live, unclaimed pass

`POST /api/guest/claim` is the only place a guest id is made:

1. `liveCode` checks the code's signature before any table read (`worker/codes.ts:103-107`), then its kind.
2. The caller is the account (as today), else the guest in the cookie, else nobody.
3. For nobody: the Directory draws a new guest id, then calls the Room's `guestClaim(id, passId, now, claimKeyHash)`.
   The Room's `usable` refuses as today (`not-found`, `pass-claimed`, `pass-revoked`, `pass-ended`), and the write
   stays one step (`UPDATE ... WHERE claimed_by IS NULL` inside `transactionSync`, `worker/room.ts` `guestClaim`).
4. Only after the Room says yes does the Directory insert the `guests` row and the `guest_gigs` row and set the
   cookie. A refused claim stores nothing.

So the number of guest ids ever made is at most the number of passes ever accepted, and passes are made only by
band admins. There is no open "make me a guest" route.

### 3.4 Every route a guest reaches, and the check on each

A guest reaches 8 routes and the band room's socket. Everything else stays on `signedIn(c)`.

| Route | Today | With this plan | Server-side check, every call |
|---|---|---|---|
| `POST /api/guest/open` | `signedIn` | no identity needed | Code signature, then kind `guest` (`passOf`). Room `usable`, changed to take "nobody": `not-found`, `pass-revoked`, `pass-ended`, and `pass-claimed` unless the caller holds it. Answers only the band name, gig name and end, as today |
| `POST /api/guest/claim` | `signedIn` | account, guest, or nobody with a `claimKey` | Section 3.3. A band member still hears `in-band` |
| `POST /api/bands/gig/open` | `signedIn` in `inGig` | `caller` | Room `inRoom(sql, id, { gigId })` (`worker/room-gig.ts:309`): a live pass for that gig or the pass's own refusal |
| `POST /api/bands/gig/pack` | `signedIn` in `inGig` | `caller` | Room `pack` (`worker/room-gig.ts:356-361`): the same `inRoom` |
| `POST /api/bands/gig/live` | `signedIn` | `caller` | A guest has no `band_index` rows, so only `guestGigsOf` feeds the list, and each gig is opened through `gigOpen`, which checks the pass (`worker/room-gig.ts:575-586`) |
| `POST /api/bands/library` | `signedIn` | `caller` | Room `inRoom(sql, id, "setlists")` (`worker/room-library.ts:248`): only a pass with the setlists switch on |
| `POST /api/chat/open` | `signedIn` | `caller`, band rooms only | A guest asking for a `dm_` room is refused `403 not-a-member` before `allowRoom`. Room `inRoom(sql, id, "chat")` (`worker/room-chat.ts:147`) |
| `POST /api/chat/send` | `signedIn` | `caller`, band rooms only | Same, in `post` (`worker/room-chat.ts:215`). The name stored with the message is the pass name (section 3.9). A guest may send what an account guest may send today, no more |
| `GET /api/rooms/<bandId>` (socket and probe) | session, `authorizeRoom` | session, else guest cookie | New Directory method `authorizeGuestRoom(guestId, version, roomId)`: the `guests` row is current and a `guest_gigs` row names that band. Then the Room's own `shutOut(sql, id, true)` (`worker/room.ts:111`) and the per-gig `liveGuestGigs` test (`:467`). The connect gate counts the guest id like an account id (`gate`, `worker/directory.ts`) |

Not reached by a guest, on purpose: `GET /api/me` (a guest cookie alone is still `401`, so the phone never mistakes
a guest for an account), `POST /api/backup` (`enterRoom` takes the guest branch only for room paths), every
`/api/friends`, `/api/codes`, `/api/shares`, `/api/bands/*` write, notes, export and DM route.

**The sweep that proves it.** `check:guest-identity` builds a list of every key in the Worker's `ROUTES` and calls
each with only a guest cookie that holds a live pass. All but the 8 allowed must answer `401` (or `404` for
`preview-enter`). The allow list is a constant in the check, so a new route opened to guests fails the check until
someone adds it there on purpose. The same sweep runs with a revoked pass and with a pass past its 7 days: then all
8 refuse too.

### 3.5 The flat 7 days (decisions 3 and 7)

| Step | Today | With `signin-guest-week` |
|---|---|---|
| Admin makes a pass | Picks Tonight, One week or a date; the phone sends `expiresAt`; the Worker caps it (`latestPassEnd`, `pass-too-long`) | No picker. The Worker sets `expires_at` to the last moment the invite can be accepted (section 9 Q1; this plan's default is 7 days from making). An `expiresAt` sent by an older cached app is accepted and ignored |
| Guest accepts | `claimed_by` is set; the end does not move | `claimed_by`, a new `claimed_at = now`, and `expires_at = now + 7 days`, in the same one-step write |
| The gig ends | The pass ends with it (`stateOf`, `usable`) | A pass with a `claimed_at` ends only by time or revoke. The guest keeps the ended gig's setlist and charts, and the chat and setlists its switches open, to the end of day 7 |
| An invite nobody accepted | Ends at the picked time or with the gig | Ends at the invite deadline. One for a gig that has ended still cannot be accepted (`pass-ended`), as today |
| Passes that exist on the day this ships | | Section 9 Q10, put to Terry together with Q1, because it decides whether decision 7 reaches passes accepted before that day. This plan's default: a pass already claimed has no `claimed_at`; it keeps its stored end and the old ends-with-the-gig rule, so no ended pass comes back to life. An unclaimed one follows the new rule when accepted |

Mechanics: `guest_passes` gains `claimed_at INTEGER` (and `claim_key TEXT` in `signin-guest-identity`), added the
way `worker/room-chat.ts:25` adds a column (`ALTER TABLE ... ADD COLUMN` only when missing). No row is rewritten,
so the down path is to ignore the columns. `PAST_GIG_MS`, `FLOOR_MS`, `MAX_PASS_MS`, `latestPassEnd` and the
`pass-too-long` refusal are removed. On the phone, `PassLength`, `passEnds`, `lastPickDay` and the picker leave
`src/guest-pass.tsx`; the Guests panel says "A guest gets 7 days from when they accept." and lists each pass as
"Not accepted yet" or with its end (`endLine`, which already shows the date).

### 3.6 After the 7 days, and creating an account (decision 8)

- At the end the Room refuses every guest route with `pass-ended`; the phone has already dropped the pack
  (`dropEndedPacks` in `src/main.tsx`, `atPassEnd` in `src/gig-view.tsx`).
- Creating an account then starts a new, empty account. Nothing links it to the old guest id, so the gig does not
  come back. A new invite, accepted while signed in, binds to the account as passes do today.
- Creating an account while the pass is still live is section 9 Q2. This plan's default: the phone calls a new
  `POST /api/guest/keep` once, signed in and still holding the guest cookie. The Directory asks each band in the
  guest's `guest_gigs` to move `claimed_by` from the guest id to the account, only for passes that are live, with
  the same end. It then moves the `guest_gigs` rows, deletes the `guests` row and clears the guest cookie. After day
  7 nothing is live, so nothing moves: decision 8 holds by construction, with no special case.

### 3.7 Rate limits and abuse

| Risk | Limit |
|---|---|
| Guessing codes | Unchanged: a code is HMAC-signed and checked before any table read (`liveCode`). A wrong code costs one HMAC and answers `404 bad-code` with no data |
| Hammering `guest/open` or `guest/claim` with a real code | A third traffic kind, `guest`, in `worker/usage-limits.ts` beside `connect` and `backup`, counted in the Directory's `usage_minute` table per code id and globally: 30 a minute for one code, 600 a minute for all. Over it: the existing `429 busy` reply with `Retry-After` |
| Minting guest ids | Bounded by accepted passes (section 3.3). Section 9 Q6 asks for a cap on passes per gig; this plan's default is 30 that are neither revoked nor ended, refused as `too-many-passes` |
| Socket storms | Unchanged: the connect gate counts 60 a minute per id and 600 globally (`ACCOUNT_CONNECTS`, `GLOBAL_CONNECTS`) |
| Another site using the cookie | Unchanged: `fromApp` refuses a POST or a socket upgrade whose `Origin` is not the app (`worker/index.ts`); the cookie is `HttpOnly`, `Secure`, `SameSite=Lax` |
| A stolen phone or a shared link | The pass binds to the first phone. The admin's Revoke ends it at once |

### 3.8 Revoke, end and cleanup

- **Revoke** needs no new code path. `guestRevoke` (`worker/room.ts:333-340`) marks the pass, replaces the gig
  secret and closes the holder's sockets by id, and the id may be a guest id. The Directory stops the code
  (`worker/room-guest.ts:284`). The cookie is not touched: every guest route asks the Room about the pass on every
  call, so a revoked guest is refused `pass-revoked` on the next one.
- **A guest has no "sign out everywhere".** The admin's Revoke is the off switch.
- **Cleanup.** A `guests` row and its `guest_gigs` rows are deleted 30 days after `last_pass_end`, a bounded delete
  run on a later claim. The Room's `everAGuest` still answers from `guest_passes`, so the share guard keeps its rule.
- **What the admin sees.** `named` (`worker/room-guest.ts:255`) finds no `users` row for a guest id, so the Guests
  panel shows the pass name and "Accepted" with the date from `claimed_at`, never an account name.
- **Privacy page.** `src/data-kinds.ts` gains the `guests` table and the `mls_guest` cookie, and the `guest_passes`
  and `guest_gigs` lines are reworded from "the account" to "the account or guest phone" (`check:privacy`).

### 3.9 The name on a guest's chat messages

Section 9 Q4. This plan's default: the name the admin typed on the pass (`guest_passes.name`, at most 40
characters, already trimmed in `fieldsIn`), or "Guest" when the admin left it blank, and the thread shows the word
"guest" after it. The guest cannot type a name, so a guest cannot pose as a bandmate. A guest still sees members
by first name only (`firstName`, `worker/room-guest.ts:130`).

## 4. The wall, the rollout switch, the asked move and the guest phone

### 4.1 The wall (decisions 1 and 2)

What a phone shows at launch, by what it holds:

| The phone holds | Online | No signal |
|---|---|---|
| An account mark (`leadSheetsSignedIn`) | The app, as today; the launch `GET /api/me` confirms it | The app from the phone, as today |
| A mark and the session-ended key | The sign-in screen that cannot be closed (`session-end-keep-data`) | The app from the phone (`session-end-keep-data`) |
| A live guest pass (section 4.4), no mark | The guest's gig screen | The guest's gig screen from the phone |
| A guest invite just opened, no mark | The pass sheet with Join; never the sign-in screen | The pass sheet's "can't reach the server" line and Try again, as today |
| Nothing | **The wall:** the sign-in screen, with sign in and create account, and no way to close it | The same screen with "Can't reach the server. Check your connection and try again." (the sheet's existing `offline` line) and Try again |

The table is the end state, with accounts required. While the setting of section 4.2 is off, the "Nothing" row
splits in two: a phone already in use with no account opens today's app, with or without a signal, and only a
brand-new phone waits for the server's answer. The launch table in 4.2 gives every case.

- **One sheet, one cannot-close mode.** `session-end-keep-data` gives `AccountSheet` a mode with no close button,
  where Escape and a tap on the backdrop do nothing. `signin-wall` turns the same mode on when the phone is walled.
  It adds no second sheet and no notice. The sheet's "You're signed out. Sign in again." line is not shown.
- **Sign out** on a walled server returns to the wall. Nothing else about Sign out or Delete account changes.
- **Links.** A band, friend, code or setlist link opened on a walled phone is kept by `src/pending-invite.ts` as
  today (24 hours) and runs after sign-in or sign-up. Today closing the sheet drops it; under the wall there is no
  close, so the invite is dropped only when used, refused or a day old.
- **No flash.** A phone whose stored answer is "1" (section 4.2: a brand-new phone, or one the server told) shows
  the existing "Checking…" hold (the `holding` line on the Bands tab) until the launch probe answers or its 5
  seconds pass. Then the wall, or the app if the server says accounts are not required. A phone at "0" is never
  held.
- **The iOS purge case stays.** A phone whose storage was cleared but whose session cookie lives is found by the
  no-mark probe in `useAccount` and opens signed in with no wall (`check:session-probe`).
- **Preview servers** (`PREVIEW_OPEN_ACCESS`) are section 9 Q5. Until Terry answers, Preview keeps
  `ACCOUNT_REQUIRED` empty and `usePreviewEntry` is not touched.

### 4.2 The rollout switch, `ACCOUNT_REQUIRED`

The wall cannot land as one change. 17 checks carry signed-out screen words and 43 check files hold at least one
case that uses the app with no account (section 5 gives them to the flip cooks); all would turn red in the PR that
adds the wall, and that PR would have to own about 54 files. So the wall ships dark, the way `MY_SONGS_PER_ACCOUNT` did on Dec 13:

- **Worker.** A var `ACCOUNT_REQUIRED` in `worker/wrangler.jsonc`, empty at first in test and production. "1" means
  required. The Worker reports it in two answers the phone already asks for, so no request is added:
  `GET /api/auth/config` gains `accountRequired: true | false`, and the `401` of `GET /api/me` carries
  `accountRequired` in its body (`Refused`'s detail, `worker/refused.ts`). The no-mark launch probe therefore
  learns the rule in its one request, and `check:session-probe`'s "exactly one anonymous GET /api/me" stays true.
- **Phone.** A new key `leadSheetsAccountRequired` holds the answer, "1" or "0". "1" walls a phone that has no
  account mark, no live guest pass and no guest invite waiting. "0" keeps today's signed-out app.
  - **A reply that carries the field writes the key.** A reply with no field (an older Worker) and no reply at all
    leave it as it is.
  - **A launch that finds no key writes one first, once:** "0" when the phone already holds a library
    (`LIBRARY_KEY`, or `OLD_LIBRARY_KEY` on a phone not yet moved to V2, in `src/storage.ts`), "1" when it holds
    neither. A phone that holds a library opened the app before this build, so it keeps today's app until a
    server tells it otherwise. A phone that holds none is brand new, and a first open needs a signal anyway
    (decision 1).
  - **The read comes before the launch's first `loadLibrary` call,** because that call writes the built-in songs
    under the library key on every phone. Measured by `reports/signin-guest-plan-fable/probe-first-launch-keys.mjs`:
    an empty phone holds exactly that one key after a launch with no tap.
  - **Written, not worked out again at each launch.** After one launch every phone holds a library, so a rule
    that looked at the library every time would open the app on a walled new phone at its second launch.
    `reports/signin-guest-plan-fable/wall-launch.mjs` models the three candidate rules (missing means required;
    worked out at every launch; written once) and shows only the third holds every case below.
- **Checks.** `startApi` (`scripts/api-session.ts`) starts the Worker with no var, so a check page gets
  `accountRequired: false` at its first launch, stores "0" and stays green. `MLS_ACCOUNT_REQUIRED=1` in the
  environment makes `startApi` pass `ACCOUNT_REQUIRED=1`; that knob is in the harness, not the product. A check
  page starts as a brand-new phone: the harness seeds only the Hold tip key, never the library (the probe's
  "check page" line). On a static site it has no Worker to answer, so it is walled: this is why the 35
  never-sign-in checks move first.
- **Deploy order.** The Worker that carries the field goes live before the phone build, or with it. If the phone
  build went first, a brand-new phone would get a reply with no field and see the sign-in screen while the setting
  is meant to be off. A phone already in use is safe either way.

What a launch shows on a phone with no account mark, no guest pass and no guest invite (made by
`node reports/signin-guest-plan-fable/wall-launch.mjs table`; the same script fails if this table and its model
ever differ):

| The phone when the launch starts (no account mark, no guest pass, no guest invite) | Stored answer | The launch probe's answer | The phone shows | Stored afterwards |
|---|---|---|---|---|
| Empty: no library key and no stored answer (its first launch ever) | none; this launch writes "1" | `accountRequired: true` | Checking…, then the wall | "1" |
| Empty: no library key and no stored answer (its first launch ever) | none; this launch writes "1" | `accountRequired: false` | Checking…, then the app | "0" |
| Empty: no library key and no stored answer (its first launch ever) | none; this launch writes "1" | a reply with no field (an older Worker) | Checking…, then the wall | "1" |
| Empty: no library key and no stored answer (its first launch ever) | none; this launch writes "1" | no reply (no signal, or slower than 5 seconds) | Checking…, then the wall | "1" |
| In use: a library key and no stored answer (its first launch on the wall build) | none; this launch writes "0" | `accountRequired: true` | the app, then the wall when the answer comes | "1" |
| In use: a library key and no stored answer (its first launch on the wall build) | none; this launch writes "0" | `accountRequired: false` | the app at once, as today | "0" |
| In use: a library key and no stored answer (its first launch on the wall build) | none; this launch writes "0" | a reply with no field (an older Worker) | the app at once, as today | "0" |
| In use: a library key and no stored answer (its first launch on the wall build) | none; this launch writes "0" | no reply (no signal, or slower than 5 seconds) | the app at once, as today | "0" |
| Stored "1" | "1" | `accountRequired: true` | Checking…, then the wall | "1" |
| Stored "1" | "1" | `accountRequired: false` | Checking…, then the app | "0" |
| Stored "1" | "1" | a reply with no field (an older Worker) | Checking…, then the wall | "1" |
| Stored "1" | "1" | no reply (no signal, or slower than 5 seconds) | Checking…, then the wall | "1" |
| Stored "0" | "0" | `accountRequired: true` | the app, then the wall when the answer comes | "1" |
| Stored "0" | "0" | `accountRequired: false` | the app at once, as today | "0" |
| Stored "0" | "0" | a reply with no field (an older Worker) | the app at once, as today | "0" |
| Stored "0" | "0" | no reply (no signal, or slower than 5 seconds) | the app at once, as today | "0" |

Read with the setting off, the table says: a phone already in use never sees the hold or the wall, signal or
not. A brand-new phone sees "Checking…" once and then today's app; if no answer comes at that launch it sees the
sign-in screen with the can't-reach line and Try again, and the next answer opens the app. Read with the setting
on: a brand-new phone is walled with or without a signal, at its first launch and every later one, and a phone
in use is walled at the first answer it gets.
- **Order of life.** Off (after `signin-wall`) → four flip cooks convert the signed-out cases, each proving its
  checks green with the knob on → `signin-wall-on` sets "1" in the test and production config and in `startApi`'s
  default → Terry deploys when he chooses → `signin-wall-cleanup` deletes the var, the key, the "0" branch and the
  signed-out screens.

This is not a test-only door: Live's own config flips it, it gives Terry a way to turn the wall on Preview before
Live and to turn it back off without a rollback, and it is deleted at the end so no second mode outlives the
rollout. The alternative, one wall PR owning every pinned check, is costed in section 8 and not recommended.

### 4.3 The asked move (decision 5)

**What moves today, silently.** On a phone that never backed up, `backupOn(account)` in `src/backup.ts` calls
`arrive(account)` and writes a fresh state. Every own song, setlist and per-song setting with no entry in
`leadSheetsLeftBy` then counts as the account's, and the first `syncBackup` uploads it.

**The change, in `signin-move-songs`.**

1. In `backupOn`, when the phone has no backup state and holds own songs or setlists with no `leadSheetsLeftBy`
   entry, mark them as left by a reserved holder, `phone`, before `arrive(account)`. The mark is the existing
   `[holder, print]` pair `leave` writes, so `leftByOthers` (`src/storage.ts`) already keeps them out of the
   account's backup and, per account, out of My Songs. `phone` can never be an account id (a 26-character ULID).
2. The account sheet then shows one new step, the ask: "Move 12 songs and 2 setlists from this phone into your
   account?" with **Move them** and **Not now**.
3. **Move them** removes the holder's marks (what `arrive` does for an account's own marks). The songs show at
   once and the next sync uploads them.
4. **Not now** changes nothing. The songs stay on the phone, hidden, and the account screen keeps a row, "12 songs
   from before your account", with Move them. What else "no" should offer is section 9 Q7.

Rules that keep it safe: nothing is deleted by either answer; a song the player edits after the mark is theirs by
the existing print rule in `leftByOthers`; phone-level settings (text size, keep awake) are not asked about and
stay with the phone; the ask works with the switch on or off, since it is about the first sign-in on a phone that
holds songs. If a second account signs in on the same phone before anyone moved them, it is asked too, and the
first to tap Move them takes them (section 9 Q7 notes this).

**Checks that pin the silent move.** One names it: `scripts/check-my-songs-per-account.ts:271-329`, "songs before
the switch: kept for the first account that signs in, hidden from the second, and still in storage". Its first
clause flips to "asked first, kept after Move them". A word grep of every `scripts/check-*.ts` ("made signed out",
"before signing in", "first sign-in keeps", "moves into", "adopt") finds no other song case; its one hit,
`scripts/check-personal-settings.ts:49`, is about Settings defaults and does not change. The other candidates that
walk a first sign-in over existing songs are `check:backup`, `check:account-library`, `check:library-consistency`
(`:255-265`, `:418-423`), `check:setlist-builder` (B13, `:2128-2228`) and `check:headless-edit` (HE5, `:245-291`).
The brief makes them the cook's queue checks.

### 4.4 The guest phone

- **One new key, `leadSheetsGuest`:** the guest id, the `claimKey`, and for each pass the band id, gig id, band
  and gig names, when it was accepted, when it ends and which reminders were dismissed. It is what lets the gig
  open with no signal and the reminders run with no server. A new module `src/guest-phone.ts` owns it.
- **Accepting.** `useInvite` still holds a landed code. For a `guest` code the invite effect in `App` goes straight
  to `GuestPassSheet` and never calls `setAccountOpen(true)`; the `guest` line leaves `LINES` in
  `src/pending-invite.ts`. `GuestPassSheet` is drawn with or without an account. Join sends the `claimKey`, stores
  the record from the answer and opens the gig.
- **Who "me" is.** The gig screens take `me` from `owner`. For a guest it is the guest id from the record, so
  `useGigStage`, `GigViewScreen` and `GuestRooms` work unchanged, and the band data on the phone
  (`leadSheetsPhoneOwner`, `src/phone-db.ts`) is the guest's.
- **What a guest sees.** A guest home (`src/guest-home.tsx`): each gig they hold a pass for, its end ("Ends Tue,
  Dec 22, 7:10 PM", from `endLine`), Open gig, and Create account. No tabs, no My Songs, no built-in sample songs,
  no Bands, no Messages: none of that was shared with them. `#/songs`, `#/setlists`, `#/bands` and `#/messages`
  on a guest phone show the guest home.
- **A `401` on a guest route** (the cookie is gone) reads as the pass being over, with the same words.
- **Create account or Sign in from the guest home** opens the normal sign-in screen, which can be closed back to
  the guest home while a pass is live.
- **`src/App.tsx` stays net-zero in lines** (`check:metronome-start` G1): the two lines named above change in
  place and `me` is computed on an existing line.

### 4.5 Reminders and the end (decisions 4 and 8)

- **In-app only, from the phone's own clock.** The record holds the end, so no server call and no signal is needed.
- **Two reminders.** From 24 hours before the end: "Your guest pass for Friday at the Elks ends in 1 day. Create an
  account to keep using Groovist after that." From 1 hour before: the same with "in 1 hour". Each has a Create
  account button and a ✕ that dismisses that reminder for that pass. The words promise the app, not the gig,
  because of decision 8. The app name comes from `APP_NAME` in `src/data-kinds.ts`.
- **Where.** On the guest home, a notice at the top. On the gig view and on stage, one line under the header: never
  a sheet over a chart while a gig is on.
- **When.** A timer to the next threshold while the app is open (the `atPassEnd` pattern in `src/gig-view.tsx`),
  and a re-check when the app comes back to the screen. A phone that was closed through a threshold shows the
  current reminder at its next open.
- **At the end.** The gig and its charts leave the phone (`dropEndedPacks`, `atPassEnd`). If no other pass is live
  the phone is walled, with one line above the sign-in screen: "Your 7 days with The Elks Band are up. Create an
  account to keep using Groovist. To see that gig again, ask the band for a new invite."
- **The limit, said plainly:** a guest who does not open the app sees no reminder. Only real push fixes that
  (section 7).

## 5. Split table

17 build cooks. None has "fable" in its id. Model per MODEL-RULES: Opus (`claude-opus-5-5`, effort high) for every
cook that touches sign-in, storage, backup or the Worker data path. The three tests-only cooks that only seed a
start touch no hard-gate file; they are marked "Opus; Sonnet-eligible" for the day the tiered pilot is released
(MODEL-RULES Nov 25 item 1 is still on hold), and the routing script decides, not this plan.

`session-end-keep-data` (queued, not part of this plan) is "SEK" below. Brief = `docs/cooks/<cook id>.md`.

| # | Cook id | Purpose | Owned files (new files marked +) | Model | After / parallel with | Checks it must run |
|---|---|---|---|---|---|---|
| 1 | `signin-checks-helpers` | One shared returning-phone start, a two-start `signUp`, the harness knob; move 7 checks | `scripts/app-page.ts`, `scripts/api-session.ts`, 7 `scripts/check-*.ts` | Opus | Now. Parallel with SEK and #4 | the 7 moved, plus `check:a11y-basics`, `check:hold-tip`, `check:list-rows`, `check:song-info`, `check:ux-layout-fix` |
| 2 | `signin-checks-start-a` | Move 14 never-sign-in checks | 14 `scripts/check-*.ts` | Opus; Sonnet-eligible | After #1. Parallel with #3 and #4 | the 14 |
| 3 | `signin-checks-start-b` | Move 11 more, prove 3 need nothing | 11 `scripts/check-*.ts` | Opus; Sonnet-eligible | After #1. Parallel with #2 and #4 | the 14 |
| 4 | `signin-guest-identity` | The Worker knows a guest with no account; 8 routes and the socket open to it; all else closed | + `worker/guest-session.ts`, `worker/directory-http.ts`, `worker/directory.ts`, `worker/index.ts`, `worker/room-guest.ts`, `worker/room.ts`, `worker/room-gig.ts`, `worker/room-library.ts`, `worker/directory-inbox.ts`, `worker/usage-limits.ts`, `src/data-kinds.ts`, + `scripts/check-guest-identity.ts`, `scripts/check-guest.ts` (one flip), `package.json` | Opus | After SEK (both edit `src/data-kinds.ts`). Parallel with #1-#3 | `check:guest-identity`, `check:guest`, `check:guest-pass-cap`, `check:guest-pass-revoke`, `check:chat`, `check:gig-plan`, `check:api`, `check:codes`, `check:join-links`, `check:sql-audit`, `check:privacy`, `check:one-copy`, `check:portable` |
| 5 | `signin-guest-week` | Flat 7 days from accepting; the pass outlives its gig; no picker | `worker/room-guest.ts`, `worker/room.ts`, `worker/index.ts`, `worker/refused.ts`, `src/guest-pass.tsx`, `src/data-kinds.ts`, + `scripts/check-guest-week.ts`, `scripts/check-guest.ts`, `scripts/check-guest-pass-cap.ts` (retired), `scripts/check-guest-pass-revoke.ts`, `package.json` | Opus | After #4 (same Worker file). Held on Q1 and Q10 | `check:guest-week`, `check:guest`, `check:guest-pass-revoke`, `check:guest-identity`, `check:join-links`, `check:gig-pack-band`, `check:gig-end-first-open`, `check:sql-audit`, `check:privacy` |
| 6 | `signin-guest-phone` | A phone with no account accepts an invite and sees only its gig | `src/App.tsx`, `src/guest-pass.tsx`, `src/pending-invite.ts`, + `src/guest-phone.ts`, + `src/guest-home.tsx`, `src/gig-view.tsx`, `src/main.tsx`, `src/account.css`, `src/data-kinds.ts`, + `scripts/check-guest-no-account.ts`, `scripts/check-guest.ts`, `package.json` | Opus | After #4, #5 and SEK | `check:guest-no-account`, `check:guest`, `check:guest-identity`, `check:ux-invite-links`, `check:links`, `check:ux-gig-view`, `check:privacy`, `check:metronome-start`, `check:one-copy` |
| 7 | `signin-guest-reminders` | 1 day and 1 hour reminders, the ended screen | `src/guest-phone.ts`, `src/guest-home.tsx`, `src/gig-view.tsx`, `src/account.css`, + `scripts/check-guest-reminders.ts`, `package.json` | Opus | After #6. Parallel with #8, #9 | `check:guest-reminders`, `check:guest-no-account`, `check:ux-gig-view`, `check:stage` |
| 8 | `signin-guest-keep` | A guest who creates an account inside the 7 days keeps the gig to its end | `worker/room-guest.ts`, `worker/room.ts`, `src/guest-phone.ts`, `src/data-kinds.ts`, + `scripts/check-guest-keep.ts`, `package.json` | Opus | After #6. Held on Q2 | `check:guest-keep`, `check:guest-identity`, `check:guest-week`, `check:guest-no-account`, `check:privacy` |
| 9 | `signin-wall` | The wall, dark behind `ACCOUNT_REQUIRED` | `worker/directory-account.ts`, `worker/index.ts`, `worker/wrangler.jsonc`, `worker/README.md`, `src/account.tsx`, `src/App.tsx`, `src/sign-in-methods.ts`, `src/data-kinds.ts`, + `scripts/check-signin-wall.ts`, `scripts/check-session-probe.ts`, `package.json` | Opus | After SEK, #1-#3 and #6. Held on Q9 | `check:signin-wall`, `check:session-probe`, `check:session-end`, `check:session-recover`, `check:account`, `check:password`, `check:google`, `check:ux-preview-entry`, `check:guest-no-account`, `check:privacy`, `check:portable`, `check:metronome-start` |
| 10 | `signin-move-songs` | Ask before no-account songs become the account's | `src/backup.ts`, `src/storage.ts`, `src/account.tsx`, `src/account.css` (only if the step needs a rule the sheet does not have), `src/data-kinds.ts`, + `scripts/check-move-songs.ts`, `package.json` | Opus | After #9 (same sheet). Held on Q7 | `check:move-songs`, `check:backup`, `check:account-library`, `check:my-songs-per-account`, `check:library-consistency`, `check:setlist-builder`, `check:headless-edit`, `check:storage`, `check:privacy` |
| 11 | `signin-flip-bands` | Convert the signed-out cases of the band and gig checks to the wall | 10 `scripts/check-*.ts` | Opus | After #9. Parallel with #12-#14 | the 10, each with its Worker on `ACCOUNT_REQUIRED` "1" |
| 12 | `signin-flip-songs` | The same for songs and setlists | 11 `scripts/check-*.ts`, `package.json` (one check retired) | Opus | After #9. Parallel with #11, #13, #14 | the 11 |
| 13 | `signin-flip-links` | The same for links, invites, chat and shares | 11 `scripts/check-*.ts` | Opus | After #9. Parallel | the 11 |
| 14 | `signin-flip-account` | The same for account, settings, session and routes | 11 `scripts/check-*.ts` | Opus | After #9. Parallel | the 11 |
| 15 | `signin-wall-on` | Turn the setting on in the test and production config and in the harness default | `worker/wrangler.jsonc`, `worker/README.md`, `scripts/api-session.ts`, `scripts/check-signin-wall.ts` | Opus | After #10-#14. Terry's go | `check:signin-wall`, `check:portable`, `check:library-consistency`; CI Deep verify is the gate for the rest |
| 16 | `signin-wall-cleanup` | Delete the switch and the "0" branch | `worker/directory-account.ts`, `worker/index.ts`, `worker/wrangler.jsonc`, `worker/README.md`, `src/account.tsx`, `src/App.tsx`, `src/sign-in-methods.ts`, `src/data-kinds.ts`, `scripts/api-session.ts`, `scripts/check-signin-wall.ts` | Opus | After #15 is live and Terry says the wall stays | `check:signin-wall`, `check:session-probe`, `check:session-end`, `check:privacy`, `check:portable`, `check:metronome-start` |
| 17 | `signin-screens-cleanup` | Delete the signed-out screens nothing can reach | `src/bands-sheet.tsx`, `src/bands.tsx`, `src/band-page.tsx`, `src/plan-gig.tsx`, `src/messages.tsx`, `src/library-lists.tsx`, `src/settings.tsx`, `src/gig-view.tsx`, `src/App.tsx` | Opus | After #16 | `check:screens`, `check:one-copy`, `check:edit-cleanup`, `check:metronome-start`, `check:ux-shell-settings`, `check:settings-panel` |

### 5.1 Order at a glance

```
now:        #1 checks-helpers        (SEK running)
then:       #2 start-a, #3 start-b   #4 guest-identity (after SEK)
then:       #5 guest-week (Q1 and Q10)
then:       #6 guest-phone
then:       #7 guest-reminders   #8 guest-keep (Q2)   #9 wall (Q9)
then:       #10 move-songs (Q7)  #11-#14 the four flips, in parallel
release:    #15 wall-on (Terry's go), deploy is Terry's
later:      #16 wall-cleanup, #17 screens-cleanup
```

The guest work (#4 to #8) and the wall work (#9 onward) meet at one point only: `signin-wall` must not wall a phone
that holds a guest pass, so it lands after `signin-guest-phone`.

### 5.2 Why each split is where it is

- **#1 apart from #2 and #3:** the shared helper is read by 95 checks; it lands alone and proven before 25 files
  lean on it. #2 and #3 are over 10 files each because every file gets the same few lines.
- **#4 is 14 files:** one identity has to reach all 8 guest routes and the socket in one PR. Half of them would be a
  guest who can open the gig and not its pack. The 7-day rule (#5) is a different question and a different review.
- **#5 after #4, not beside it:** both rewrite `worker/room-guest.ts`.
- **#7 and #8 apart from #6:** #6 is the only one of the three that edits `src/App.tsx`; reminders are UI and timers;
  keep is Worker data path and waits on Q2.
- **#9 and #10 apart:** the wall is sign-in; the asked move is storage and backup. Each is a hard gate alone.
- **Four flip cooks:** 43 check files, grouped by area so one reviewer reads one kind of screen.
- **#15 is its own cook** so the change that turns the wall on is four files and one decision.
- **#16 and #17 apart:** the switch removal touches sign-in again; the dead screens are deletions in 9 UI files.

## 6. Briefs and brief audit

One brief per cook, `docs/cooks/<cook id>.md`, in the shape of `BRIEF-session-end-keep-data.md` and
`BRIEF-TEMPLATE-testsfirst.md`:

- **HANDOFF:** GOAL, DECIDED, REJECTED, DONE MEANS, SOURCE, NEEDS TERRY (the six lines), with Ruled out, Context
  budget and the Changes line beside them.
- **Owned files**, with the reason whenever a cook owns more than 10.
- **Rule flips:** case names and line ranges at 106e0cd covering asserts, until-waits and shared helpers, found by
  grepping every check for its storage keys, cookie clears and sheet-close helpers (the `pins` mode of the
  measuring script), and the rule for anything else red (`REPIN-NEEDED`, then stop).
- **Required test cases** and **Tests the reviewer will expect:** 360/390/768/1024/1280 px, light and dark, wherever
  a screen changes; a happy path and a failure; timing bounds; a seeded 500-case loop where code merges or migrates;
  the bite proof.
- **Evidence checklist**, one proof per objective, ending with the REPORT table line.
- **Rules:** own worktree, context pack first, never push or deploy, theme tokens only, 44 px targets, anti-AI
  styling (no gradients, glows, glassy panels, card stacks), and for every cook that edits `src/App.tsx` the
  net-zero line rule (`check:metronome-start` G1) and the 372-character line cap. Any new localStorage key is
  described in `src/data-kinds.ts` in the same cook (`check:privacy`): `leadSheetsGuest` in `signin-guest-phone`,
  `leadSheetsAccountRequired` in `signin-wall`.
- In `src/account.tsx`, `src/App.tsx` and `src/backup.ts` the briefs name functions, never lines.

Each brief is written to be copied to `briefs\BRIEF-<cook id>.md` unchanged. A brief whose NEEDS TERRY line names
a question is complete but must not be released until CoS writes Terry's answer into that line.

### Brief audit

Made by `node reports/signin-guest-plan-fable/audit-briefs.mjs` (it exits 1 on any gap; saved output:
`reports/signin-guest-plan-fable/brief-audit.md`). For each brief it checks the nine HANDOFF lines, the seven
sections, the last line, that every owned file exists at 106e0cd or is created by an earlier brief, that every
check named under Rule flips exists or is created by an earlier brief, that the id has no "fable", that the widths
are stated or marked "does not apply", and that the styling rule is present. "Line refs" counts the lines and line
ranges cited under Rule flips.

| Brief | HANDOFF | Changes | Owned files | Rule flips with file:line | Evidence | Audit |
|---|---|---|---|---|---|---|
| `docs/cooks/signin-checks-helpers.md` | 9 of 9 lines | none in the product | 9 | 4 line refs in 1 check files | 5 rows | ready |
| `docs/cooks/signin-checks-start-a.md` | 9 of 9 lines | none in the product | 14 | 8 line refs in 14 check files | 4 rows | ready |
| `docs/cooks/signin-checks-start-b.md` | 9 of 9 lines | none in the product | 11 | 9 line refs in 11 check files | 5 rows | ready |
| `docs/cooks/signin-flip-account.md` | 9 of 9 lines | none in the product | 11 | 59 line refs in 11 check files | 6 rows | ready |
| `docs/cooks/signin-flip-bands.md` | 9 of 9 lines | none in the product | 10 | 59 line refs in 10 check files | 5 rows | ready |
| `docs/cooks/signin-flip-links.md` | 9 of 9 lines | none in the product | 11 | 35 line refs in 11 check files | 6 rows | ready |
| `docs/cooks/signin-flip-songs.md` | 9 of 9 lines | none in the product | 12 | 39 line refs in 11 check files | 5 rows | ready |
| `docs/cooks/signin-guest-identity.md` | 9 of 9 lines | stated | 14 | 10 line refs in 3 check files | 9 rows | ready |
| `docs/cooks/signin-guest-keep.md` | 9 of 9 lines | stated | 6 | 3 line refs in 3 check files | 6 rows | ready |
| `docs/cooks/signin-guest-phone.md` | 9 of 9 lines | stated | 12 | 17 line refs in 3 check files | 9 rows | ready |
| `docs/cooks/signin-guest-reminders.md` | 9 of 9 lines | stated | 6 | 3 line refs in 3 check files | 8 rows | ready |
| `docs/cooks/signin-guest-week.md` | 9 of 9 lines | stated | 11 | 30 line refs in 3 check files | 8 rows | ready |
| `docs/cooks/signin-move-songs.md` | 9 of 9 lines | stated | 7 | 11 line refs in 8 check files | 8 rows | ready |
| `docs/cooks/signin-screens-cleanup.md` | 9 of 9 lines | stated | 9 | 14 line refs in 15 check files | 6 rows | ready |
| `docs/cooks/signin-wall-cleanup.md` | 9 of 9 lines | stated | 10 | 4 line refs in 4 check files | 7 rows | ready |
| `docs/cooks/signin-wall-on.md` | 9 of 9 lines | stated | 4 | 3 line refs in 3 check files | 6 rows | ready |
| `docs/cooks/signin-wall.md` | 9 of 9 lines | stated | 11 | 14 line refs in 5 check files | 15 rows | ready |

17 briefs, 0 gaps.

## 7. Real phone push (costed, not in any brief)

Nothing here is built by this plan. It is what real push would take, so Terry can decide later with the price in
front of him.

### 7.1 What exists

Nothing. `public/sw.js` caches files and answers fetches; it has no `push` or `notificationclick` handler. No code
asks for notification permission, no table stores a subscription, the Worker has no `scheduled` handler and
`worker/wrangler.jsonc` has no cron trigger.

### 7.2 The parts, each with its cost

| Part | What it is | Cost and who |
|---|---|---|
| VAPID keys | One P-256 key pair for the server. The public half is served to the app; the private half is a Worker secret | Terry or CoS, about an hour: make the pair, `wrangler secret put` on test and production. A cook cannot do it (secrets, Cloudflare access) |
| Permission prompt | The browser's own "Allow notifications?" It may only follow a tap, so a button on the guest home after Join ("Remind me on this phone"), never at first open. A no is final until the person changes it in the phone's settings; the in-app reminders stay as the fallback | Part of one cook |
| Subscription storage | A Directory table: who (guest id or account id), the push endpoint, its two keys, when it was made. Routes to subscribe and unsubscribe, open to a guest through `caller(c)`. Deleted when the pass ends or the push service answers 404 or 410. Two new lines on the privacy page | One Opus cook (Worker data path) |
| Sending | A signed request (a VAPID token, ES256, which WebCrypto in a Worker can make) to the endpoint the phone gave. With a payload the body must also be encrypted (RFC 8291); the repo rule is no new libraries, so that is about 200 lines of hand-written crypto with test vectors. A push with no payload skips the encryption: the service worker wakes and shows fixed words. That second way is the cheap one and needs a short spike to confirm it on iPhone | One Opus cook; plus the spike |
| Worker cron | The reminders are due at fixed times per pass. A cron trigger every 5 minutes (`triggers.crons` in `worker/wrangler.jsonc`, a `scheduled` handler in `worker/index.ts`) reads a small table of due reminders and sends them. The Directory's one alarm is already used for closing rooms, so cron is the simpler clock | Same cook as sending. 288 runs a day; Cloudflare cost is negligible, and the push services charge nothing |
| Service worker | `push` and `notificationclick` handlers in `public/sw.js`, which today only caches. `check:offline` and the precache list pin that file | One Opus cook |
| Endpoint safety | The Worker posts to a URL the phone supplied. It must accept only the known push hosts (Apple's, Google's, Mozilla's, Microsoft's), or the route becomes a way to make the Worker call any address. The host list lives in a data file because `check:portable` scans `worker/` | In the storage cook |
| Real-phone testing | Headless Chrome cannot receive a real push. Checks can cover subscribe, the due table and the token's shape against a fake endpoint. Delivery has to be tried by hand on one iPhone and one Android phone | Terry or a tester, about an hour per release that touches it |

Total: four Opus cooks (keys and config, storage, sending with cron, service worker with the prompt), one spike,
one secrets step by Terry, and hand testing on two phones. About the size of the guest phone work in this plan.

### 7.3 iPhone limits

- Web push on iPhone and iPad works only from iOS 16.4 on, and **only for a web app that was added to the Home
  Screen**. A guest who opens the invite in Safari and stays in Safari can never get a push.
- The permission prompt must come from a tap inside that Home Screen app.
- A Home Screen app keeps its own storage and cookies, apart from Safari's. A guest who accepts in Safari and then
  adds the app to the Home Screen opens an app that holds no pass (section 9 Q3). For push to reach guests on
  iPhone the order has to be: add to Home Screen, open the invite there, Join, allow notifications. That is four
  steps for a 7-day fill-in player, and an invite link tapped in Messages opens Safari, not the Home Screen app.
- Every push must show a notification; silent pushes are not allowed.
- Android Chrome has none of these limits: push works in a normal tab.

### 7.4 Risk, and the recommendation

- The people who most need the reminder, guests who stopped opening the app, are the least likely to have added it
  to the Home Screen and allowed notifications.
- A lock-screen notification shows text to anyone holding the phone; it should name the app only, not the band.
- A reminder must never sound during a gig; the 1-hour reminder can fall inside one.
- Subscriptions go stale; a send that fails must delete the row, not retry forever.

Recommendation: ship the in-app reminders, watch whether real guests miss them, and decide on push after that.
If Terry wants push sooner, the spike on payload-free push on an iPhone Home Screen app is the first hour to spend.

## 8. Cost and risk

### 8.1 Cost

| What | Size |
|---|---|
| Build cooks | 17, all Opus: 3 tests-only, 5 guest, 2 wall and move, 4 flips, 1 config, 2 cleanup |
| Files | About 34 product files touched or added (14 under `worker/`, 20 under `src/`), 7 new checks, 2 checks retired, and about 77 existing check files edited (32 seeded for a returning-phone start, 43 flipped, 2 guest checks re-pinned) |
| Each cook | Sized for one sitting of about an hour plus its proof runs. The largest are `signin-guest-identity` (14 files), `signin-guest-phone` (12) and `signin-wall` (11); each says why it is over 10 |
| CI | One Deep verify per PR (about 110 minutes each); `signin-wall-on` is the one PR whose proof is the whole suite |
| Terry | Five answers before their cooks (Q1, Q2, Q7, Q9, Q10), the go for `signin-wall-on`, the deploy, and the word that lets `signin-wall-cleanup` start |

The alternative to the switch, one PR that adds the wall and flips every pinned check, would own about 54 files
(11 product, 43 checks), could not be reviewed as one change, and every flaky auth check would gate it at once.
It is not recommended.

### 8.2 Risks

| Risk | What limits it |
|---|---|
| The first-launch hold changes first-paint timing for a check on a fresh browser profile | `signin-wall` runs 12 named checks; the checks cooks have already moved the 35 that never sign in; CI Deep verify on its PR is the gate; anything red is REPIN-NEEDED, not patched |
| A flip cook finds the wall misbehaving | Each flip brief says: a product bug stops the cook and is reported, never fitted around |
| Line numbers in the briefs go stale when `session-end-keep-data` merges | Every brief gives the grep that finds its pins again; the three source files are cited by function |
| A guest accepts in Safari, then adds the app to the Home Screen on an iPhone, and the new app has no pass | Today's rule answers it (`pass-claimed`, ask the band for a new one); Q3 asks Terry whether that is good enough |
| A Live user with no account clears their browser before signing up | Their songs were only ever on that phone; this is true today. The wall does not delete or hide them, and the asked move uploads them on a yes |
| A phone already in use with no account gets the wall build while the setting is off | Its first launch on that build writes "0" before anything else, so it opens today's app with or without a signal, on an older Worker too. `check:signin-wall` "in use, off" covers no signal, a slow reply and a reply with no field |
| A brand-new phone that cannot reach the server while the setting is off | It sees the sign-in screen with the can't-reach line and Try again, where today it would open the app with the built-in songs. It holds nothing, it can sign in or create an account, and the next answer opens the app. It only happens when the Worker is down or slower than 5 seconds at that one launch, since the phone has just loaded the app from the network. Named in Q9, because Q9 is the go for shipping dark |
| The phone build goes live before the Worker that carries the field | Then every brand-new phone gets a reply with no field and is walled while the setting is off. The Worker deploys before the phone build or with it (section 4.2); the deploy is Terry's, and the `signin-wall` brief says so in its REPORT note for him. A phone already in use is not affected |
| A phone that last heard "0" stays in the old mode while it has no signal | By design until it is next online; `signin-wall-cleanup` removes the old mode for good |
| Two modes live during the rollout | The window is bounded by `signin-wall-cleanup`; `check:signin-wall` proves both modes while both exist |
| A guest cookie and a session on one phone | "Session wins" is one rule in `caller(c)`, with a case in `check:guest-identity`; the shared-phone cases in `check:guest-no-account` |
| A test-speed setting reaching Live (`GUEST_DAY_MS`) | It follows `CODE_MINUTE_MS`: unset in every config block, and `check:guest-week` "config" asserts that |
| The guest id count grows without bound | It cannot pass the number of accepted passes; rows are deleted 30 days after their last pass ends; Q6 adds a per-gig cap |
| 17 cooks is a long chain | The first four need no answer from Terry and can start now; the guest half and the wall half are independent until `signin-wall` |

## 9. NEEDS TERRY

None of these is settled by this plan. Each has the default the plan was written around, so a "yes, as written"
releases the cook unchanged. Five hold a cook; the rest hold nothing but should be seen before the wall goes live.

| # | Question | The plan's default | Holds |
|---|---|---|---|
| Q1 | How long does a guest invite stay open before anyone accepts it? Today the admin's picked end covers both. | 7 days from when the admin makes it. An invite for a gig that has ended cannot be accepted | `signin-guest-week`, and through it the guest phone cooks |
| Q2 | A guest creates an account while their pass is still live (for example from the "1 day left" reminder). Do they keep that gig until the pass's own end? Decision 8 covers only "after the 7 days". | Yes: the pass moves to the new account with the same end, and nothing is extended | `signin-guest-keep` |
| Q3 | A guest accepts on one phone or browser, then opens the invite on another, or adds the app to the Home Screen on an iPhone (which starts with no pass). | Today's rule: the pass belongs to the first phone, and the screen says to ask the band for a new one | nothing |
| Q4 | What name shows on a guest's chat messages, now that there is no account name? | The name the admin typed on the pass, or "Guest" when blank, marked as a guest. The guest cannot type one | nothing (a typed name would be a later cook) |
| Q5 | Preview servers give each visitor an account with no sign-in today (`PREVIEW_OPEN_ACCESS`). Does that stay? | Unchanged: Preview keeps its automatic accounts and the wall stays off there | nothing until `signin-wall-on` |
| Q6 | Should one gig have a cap on guest passes, since each accepted pass now makes an identity with no account behind it? | 30 passes that are neither revoked nor ended. Not in any brief until answered; it would join `signin-guest-week` | nothing |
| Q7 | The asked move: when the player taps Not now, is leaving the songs on the phone with a "Move them" row enough, or should there also be a way to delete them? And if a second account signs in on that phone first, may it take them? | The songs stay on the phone and are never deleted by the ask; any account that signs in on that phone is offered them until one takes them | `signin-move-songs` |
| Q8 | A person who already has an account and is signed in opens a guest invite. | As today: the pass binds to their account, with the flat 7 days | nothing |
| Q9 | May the wall ship turned off behind a server setting, be turned on by config when you say go, and have the setting deleted afterwards? While it is off, a phone already in use sees no change. One thing does change: a brand-new phone that cannot reach the server at its first launch sees the sign-in screen with Try again, not the app (section 8.2). | Yes (section 4.2). The other way is one PR of about 54 files | `signin-wall` and everything after it |
| Q10 | Guest passes that already exist on the day `signin-guest-week` ships. Decision 7 says a pass runs its full 7 days even if its gig ends sooner; does that reach a pass accepted before that day? | No: accepted ones keep the end the admin picked and still end with their gig, so no ended pass comes back; unaccepted ones follow the new rule when accepted | `signin-guest-week` (put to Terry together with Q1; the cook is already held on Q1, so this adds no wait) |
| Q11 | Should players on Live who have no account be told before the wall turns on (a line in the app for a week or two)? | No notice is planned; their songs stay on the phone and the asked move offers them at sign-up | nothing (a yes would be one small cook before `signin-wall-on`) |

## 10. Where this plan changed the brief, and why

| Change | Why |
|---|---|
| A design section (4) was added and the brief's sections 4, 5 and 6 became 5, 6 and 7 to 9 | The wall, the switch, the asked move and the guest phone needed one place the briefs can cite |
| 35 never-sign-in checks, not "about 28" | 28 use the shared openers; 7 more start Chrome themselves, use the fake DOM or server-render. All 35 are in section 2.2 |
| Three tests-only cooks, not one | The shared helper lands alone first; the 25 files that lean on it follow in two parallel cooks |
| A rollout switch, `ACCOUNT_REQUIRED` | Not asked for. Without it the wall PR owns about 54 files. It is the release lever for Live and is deleted at the end (Q9) |
| The first launch on the wall build writes the stored answer: "0" on a phone that already holds a library, "1" on a brand-new one | Not asked for. The first draft said a missing answer means required, which would have walled every no-account phone on Live that opened with no signal while the setting was still off (self-check P2, Dec 15). The launch table in 4.2 is generated from a model that fails if the docs drift from it |
| A `claimKey` on the claim | The brief listed "claim token"; here it has a job: a claim whose answer is lost can be repeated without locking the guest out |
| `signin-guest-keep` | Decision 8 covers after the 7 days only; a guest who signs up inside them needed an answer (Q2) |
| The reminder words promise the app, not the gig | Decision 8: an account does not bring the gig back, so the nudge must not say it does |
| Two checks retire (`check:guest-pass-cap`, `check:songs-signed-out-prompt`) | Each one's whole subject is removed. Their briefs allow the one package.json line removal and name what replaces them |
| `GUEST_DAY_MS` | Checks reach "day 7" today by having the admin pick a short pass; with no picker they need the pattern `CODE_MINUTE_MS` already set |
| Sonnet named only as "eligible" | The tiered pilot is on hold in MODEL-RULES; the routing script decides |
| The briefs cite lines in `scripts/` and `worker/`, functions in three `src` files | As the brief asked for those three files; `worker/` and `scripts/` lines come with the grep that finds them again |

## Appendix A. The 111 app-opening checks that sign in

Generated by `node reports/signin-guest-plan-fable/measure-checks.mjs fallout` at 106e0cd. "sheet" is the app's own
sign-in screen, "api" a sign-up or sign-in over HTTP, "mark" the `leadSheetsSignedIn` key, "preview" the Preview entry.
The grep line is the first sign-in line in the file.

| Check | Opens the app by | Signs in | Start | The grep line |
|---|---|---|---|---|
| check:a11y-basics | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-a11y-basics.ts:143 `await app.signUp("Sam Rivera");` |
| check:account-delete | chrome | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-account-delete.ts:315 `await click("New here? Create an account");` |
| check:account-signout-handles | app-page | yes (sheet, api, preview) | starts signed out, signs in on the sign-in screen | scripts/check-account-signout-handles.ts:131 `await app.click("Sign in with a password");` |
| check:account | chrome | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-account.ts:77 `check((await sheetButtons()).includes("Sign in with Face ID or fingerprint"), "Sign in offers Face ID or finge` |
| check:backup-on-hide | chrome | yes (mark) | signs in by API, cookie or mark | scripts/check-backup-on-hide.ts:106 `localStorage.setItem("leadSheetsSignedIn", ${js(USER)});` |
| check:backup | chrome | yes (api) | signs in by API, cookie or mark | scripts/check-backup.ts:132 `const a = new Device(new Phone(base), iphone);` |
| check:band-chart-room | chrome | yes (mark) | signs in by API, cookie or mark | scripts/check-band-chart-room.ts:156 `localStorage.setItem("leadSheetsSignedIn", cfg.me);` |
| check:band-dead-ends | app-page | yes (sheet, api, preview) | starts signed out, signs in on the sign-in screen | scripts/check-band-dead-ends.ts:122 `await app.signUp(name);` |
| check:band-library | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-band-library.ts:226 `await app.signUp("Sam Rivera");` |
| check:band-move | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-band-move.ts:224 `await app.signUp("Sam Rivera");` |
| check:band-settings | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-band-settings.ts:111 `await app.signUp("Sam Rivera");` |
| check:band-song-dupes | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-band-song-dupes.ts:120 `await app.signUp("Sam Rivera");` |
| check:band-status | app-page | yes (api) | signs in by API, cookie or mark | scripts/check-band-status.ts:295 `const terry = await passwordPlayer(base, TEST_ORIGIN, "Terry Bass", "terrybass");` |
| check:bands | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-bands.ts:224 `await app.click("New here? Create an account");` |
| check:chat-songs | chrome | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-chat-songs.ts:191 `await app.signUp("Sam Rivera");` |
| check:chat | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-chat.ts:301 `await app.signUp("Sam Rivera");` |
| check:chord-edit | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-chord-edit.ts:254 `if (path === "/api/auth/config") {` |
| check:chordpro-phone | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-chordpro-phone.ts:825 `await appUi.signUp("Sam Rivera");` |
| check:codes | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-codes.ts:237 `await app.signUp("Sam Rivera");` |
| check:delete-account-wipe | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-delete-account-wipe.ts:283 `await page.signUp(name);` |
| check:display-name-clean | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-display-name-clean.ts:317 `await app.signUp("Sam Rivera");` |
| check:e2e-walks | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-e2e-walks.ts:108 `/** Settings, Sign in, Sign in with a password, the @name and password, Sign in: the route `check:password` us` |
| check:existing-song-cancel | app-page | yes (mark) | signs in by API, cookie or mark | scripts/check-existing-song-cancel.ts:227 `await s.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)})`);` |
| check:fanout | app-page | yes (api) | signs in by API, cookie or mark | scripts/check-fanout.ts:935 `const lee = await passwordPlayer(base, origin, "Lee Leader", "leeleader");` |
| check:friends | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-friends.ts:162 `await app.signUp("Sam Rivera");` |
| check:gig-check-in | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-gig-check-in.ts:617 `await app.click("Sign in with a password");` |
| check:gig-corners | chrome | yes (mark) | signs in by API, cookie or mark | scripts/check-gig-corners.ts:172 `if (cfg.me) localStorage.setItem("leadSheetsSignedIn", cfg.me);` |
| check:gig-date-display | app-page | yes (sheet) | starts signed out, signs in on the sign-in screen | scripts/check-gig-date-display.ts:395 `await app.signUp("Sam Rivera");` |
| check:gig-date-window | app-page | yes (sheet) | starts signed out, signs in on the sign-in screen | scripts/check-gig-date-window.ts:380 `await app.signUp("Sam Rivera");` |
| check:gig-end-first-open | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-gig-end-first-open.ts:91 `const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");` |
| check:gig-pack-band | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-gig-pack-band.ts:336 `await app.signUp("Sam Rivera");` |
| check:gig-plan-record | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-gig-plan-record.ts:252 `await app.pick("Sign in");` |
| check:gig-plan | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-gig-plan.ts:210 `await app.signUp("Sam Rivera");` |
| check:gig-songs | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-gig-songs.ts:228 `await app.signUp("Sam Rivera");` |
| check:google | chrome | yes (api) | signs in by API, cookie or mark | scripts/check-google.ts:8 `const CALLBACK_PATH = "/api/auth/google/callback";` |
| check:guest-pass-cap | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-guest-pass-cap.ts:130 `const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");` |
| check:guest-pass-revoke | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-guest-pass-revoke.ts:154 `if (path === "/api/auth/config") return send(200, { google: false, password: false, previewOpen: false });` |
| check:guest | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-guest.ts:539 `await app.click("New here? Create an account", signInSheet);` |
| check:headless-driver | headless | yes (mark) | signs in by API, cookie or mark | scripts/check-headless-driver.ts:517 `await headless!.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)}); true`);` |
| check:headless-edit | headless | yes (mark) | signs in by API, cookie or mark | scripts/check-headless-edit.ts:136 `localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)});` |
| check:headless-text-size | headless | yes (mark) | signs in by API, cookie or mark | scripts/check-headless-text-size.ts:115 `if (${js(who?.userId ?? null)} === null) localStorage.removeItem("leadSheetsSignedIn");` |
| check:hold-band-songs | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-hold-band-songs.ts:197 `await app.signUp("Sam Rivera");` |
| check:hold-members | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-hold-members.ts:186 `await app.signUp("Sam Rivera");` |
| check:hold-my-songs | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-hold-my-songs.ts:307 `await app.signUp("Sam Rivera");` |
| check:hold-setlists | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-hold-setlists.ts:268 `await app.signUp("Sam Rivera");` |
| check:hold-tip | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-hold-tip.ts:411 `await app.signUp("Sam Rivera");` |
| check:import-setlist | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-import-setlist.ts:423 `await app.signUp("Sam Rivera");` |
| check:join-links | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-join-links.ts:230 `await app.click("New here? Create an account", signInSheet);` |
| check:leader-drawer | chrome | yes (mark) | signs in by API, cookie or mark | scripts/check-leader-drawer.ts:167 `localStorage.setItem("leadSheetsSignedIn", cfg.me);` |
| check:library-consistency | chrome | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-library-consistency.ts:366 `await page.signUp("Al Bass");` |
| check:links | app-page | yes (api) | signs in by API, cookie or mark | scripts/check-links.ts:380 `const lee = await passwordPlayer(base, origin, "Lee Leader", "leeleader");` |
| check:list-rows | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-list-rows.ts:268 `await app.signUp("Sam Rivera");` |
| check:lyric-edit | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-lyric-edit.ts:529 `await page.pick("Sign in");` |
| check:member-confirms | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-member-confirms.ts:152 `await app.signUp("Sam Rivera");` |
| check:metronome-icon | chrome | yes (mark) | signs in by API, cookie or mark | scripts/check-metronome-icon.ts:902 `localStorage.setItem("leadSheetsSignedIn", "u_check");` |
| check:metronome-start | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-metronome-start.ts:506 `await app.signUp("Ada Alto");` |
| check:mirror | app-page | yes (api) | signs in by API, cookie or mark | scripts/check-mirror.ts:224 `const terry = await passwordPlayer(base, origin, "Terry", "terrylead");` |
| check:my-songs-per-account | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-my-songs-per-account.ts:533 `await page.signUp("Al Bass Two");` |
| check:new-song-draft | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-new-song-draft.ts:287 `if (path === "/api/auth/sign-out") {` |
| check:new-song | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-new-song.ts:631 `await page.signUp("Pat Bass");` |
| check:original-key-button | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-original-key-button.ts:472 `const terry = await passwordPlayer(api.base, origin, "Terry Keys", "terrykeys");` |
| check:p4-pins | chrome | yes (mark) | signs in by API, cookie or mark | scripts/check-p4-pins.ts:177 `if (cfg.me) localStorage.setItem("leadSheetsSignedIn", cfg.me);` |
| check:password | chrome | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-password.ts:306 `// the ways this server offers, or a player sees it, and taps it, with no Sign in with a password.` |
| check:phone-layout | app-page | yes (sheet) | starts signed out, signs in on the sign-in screen | scripts/check-phone-layout.ts:176 `await app.signUp("Lee Long");` |
| check:removed-member-code | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-removed-member-code.ts:157 `await app.signUp("Sam Rivera");` |
| check:routes | chrome | yes (mark) | signs in by API, cookie or mark | scripts/check-routes.ts:541 `same(await page.evaluate("localStorage.getItem('leadSheetsSignedIn')"), null, "this phone is signed out");` |
| check:save-model | fake-dom | yes (mark) | signs in by API, cookie or mark | scripts/check-save-model.ts:28 `const MARK_KEY = "leadSheetsSignedIn";` |
| check:save-on-exit | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-save-on-exit.ts:277 `await tap("Sign in with a password", sheet);` |
| check:saved-links | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-saved-links.ts:697 `await app.signUp("Sam Rivera");` |
| check:search | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-search.ts:205 `await app.signUp("Sam Rivera");` |
| check:security-headers | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-security-headers.ts:459 `await app.click("New here? Create an account", signInSheet);` |
| check:send-song | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-send-song.ts:235 `await app.signUp("Sam Rivera");` |
| check:session-probe | app-page | yes (mark) | signs in by API, cookie or mark | scripts/check-session-probe.ts:65 `const MARK = "leadSheetsSignedIn";` |
| check:session-recover | app-page | yes (sheet, mark) | starts signed out, signs in on the sign-in screen | scripts/check-session-recover.ts:344 `await app.pick("Sign in");` |
| check:setlist-band-refs | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-setlist-band-refs.ts:156 `await app.signUp("Sam Rivera");` |
| check:setlist-builder | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-setlist-builder.ts:1567 `await app.signUp("Sam Builder");` |
| check:setlist-code | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-setlist-code.ts:185 `await app.click("New here? Create an account");` |
| check:setlist-tap-guard | app-page | yes (mark) | signs in by API, cookie or mark | scripts/check-setlist-tap-guard.ts:475 `localStorage.setItem("leadSheetsSignedIn", ${js(TEST_ACCOUNT.userId)});` |
| check:settings-panel | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-settings-panel.ts:970 `await tap(`__p5.button(${SHEET}, "Sign in with a password")`, "Sign in with a password");` |
| check:share-follow | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-share-follow.ts:1301 `await app.signUp("Sam Rivera");` |
| check:share-revoke-friend | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-share-revoke-friend.ts:642 `await app.signUp("Sam Rivera");` |
| check:share-revoke | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-share-revoke.ts:565 `await app.signUp("Mike Keys");` |
| check:shared-by-me | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-shared-by-me.ts:84 `await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}` |
| check:shared-setlists | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-shared-setlists.ts:454 `await app.signUp("Sam Rivera");` |
| check:song-editor-focus | app-page | yes (mark) | signs in by API, cookie or mark | scripts/check-song-editor-focus.ts:244 `await s.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)})`);` |
| check:song-import | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-song-import.ts:1771 `await app.pick("Sign in");` |
| check:song-info | chrome | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-song-info.ts:675 `await app.signUp("Sam Rivera");` |
| check:song-notes | chrome | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-song-notes.ts:366 `await app.signUp("Sam Rivera");` |
| check:song-paste | app-page | yes (mark) | signs in by API, cookie or mark | scripts/check-song-paste.ts:1470 `await s.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)})`);` |
| check:song-search | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-song-search.ts:1423 `const [bea, pat, cal] = [await passwordPlayer(apiUrl, TEST_ORIGIN, "Bea", "bea"), await passwordPlayer(apiUrl,` |
| check:song-text-size | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-song-text-size.ts:267 `await app.pick("Sign in");` |
| check:songs-signed-out-prompt | app-page | yes (sheet, mark) | starts signed out, signs in on the sign-in screen | scripts/check-songs-signed-out-prompt.ts:160 `assert.ok((await app.texts(".account-sheet button")).includes("New here? Create an account"), "the usual sign-` |
| check:stage | chrome | yes (mark) | signs in by API, cookie or mark | scripts/check-stage.ts:151 `if (cfg.me) localStorage.setItem("leadSheetsSignedIn", cfg.me);` |
| check:sync-rating | chrome | yes (api) | signs in by API, cookie or mark | scripts/check-sync-rating.ts:477 `const lee = await passwordPlayer(base, origin, "Lee Leader", "leeleader");` |
| check:tab-retire | app-page | yes (sheet, api, mark) | starts signed out, signs in on the sign-in screen | scripts/check-tab-retire.ts:160 `await app.signUp("Pat Page");` |
| check:unsaved-edit-guard | app-page | yes (mark) | signs in by API, cookie or mark | scripts/check-unsaved-edit-guard.ts:185 `await s.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)})`);` |
| check:update-now | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-update-now.ts:357 `await evaluate(`fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json", "` |
| check:ux-band-page | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-band-page.ts:185 `await app.signUp("Sam Rivera");` |
| check:ux-band-status | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-band-status.ts:141 `await app.signUp("Sam Rivera");` |
| check:ux-chat-rooms | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-chat-rooms.ts:184 `await app.signUp("Sam Rivera");` |
| check:ux-collapse-everywhere | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-collapse-everywhere.ts:201 `await app.signUp("Sam Rivera");` |
| check:ux-gig-view | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-gig-view.ts:191 `await app.signUp("Sam Rivera");` |
| check:ux-invite-links | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-invite-links.ts:115 `await app.click("New here? Create an account", signInSheet);` |
| check:ux-layout-fix | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-layout-fix.ts:206 `await app.signUp("Sam Rivera");` |
| check:ux-metronome-sheet | app-page | yes (sheet) | starts signed out, signs in on the sign-in screen | scripts/check-ux-metronome-sheet.ts:676 `await app.signUp(name);` |
| check:ux-passkey-msg-fix | chrome | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-passkey-msg-fix.ts:10 `const PASSKEY = "Sign in with Face ID or fingerprint";` |
| check:ux-plan-gig-route | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-plan-gig-route.ts:189 `await app.signUp("Sam Rivera");` |
| check:ux-preview-entry | app-page | yes (sheet, api, preview) | starts signed out, signs in on the sign-in screen | scripts/check-ux-preview-entry.ts:55 `const hit = prompts.reduce((text, words) => text.split(words).join(""), document.body?.innerText ?? "").match(` |
| check:ux-sheet-controls-save | app-page | yes (api, mark) | signs in by API, cookie or mark | scripts/check-ux-sheet-controls-save.ts:207 `const player = await passwordPlayer(base, origin, name, handle);` |
| check:ux-shell-settings | app-page | yes (sheet, api) | starts signed out, signs in on the sign-in screen | scripts/check-ux-shell-settings.ts:267 `await tap("Sign in with a password", SHEET);` |
| check:ux-theme-sweep | app-page | yes (sheet) | starts signed out, signs in on the sign-in screen | scripts/check-ux-theme-sweep.ts:547 `await app.signUp("Sam Rivera");` |
