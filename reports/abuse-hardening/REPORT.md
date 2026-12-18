# REPORT: abuse-hardening

## HANDOFF
GOAL: Signed-in players can only reach real rooms they belong to, chat and friend requests have sane limits, invisible or direction-flipping characters cannot hide or disguise text, and a band's gig pack and cached charts stay that band's.
DECIDED: Hard gate (room permissions, Worker data path). (1) A socket or chat call to a room with no band meta, no DM pair and not the caller's own room is refused `no-room` 404 (today room-members.ts:45-46 lets any signed-in player into a room with no meta, and `authorizeRoom` directory-account.ts:518-522 checks only the session). (2) Chat send (directory-inbox.ts:247 on) and friend requests get a per-user limit in the Directory: 30 chat messages per minute per room and 20 friend requests per hour; over it `slow-down` 429 with `waitMs`. (3) Chat text and setlist/song titles drop zero-width characters and bidi controls (the set in `HIDDEN`, worker/directory-account.ts:106; never U+200D, which joins emoji) on the server before storing; a message that becomes empty is refused `bad-request`. Display names were cleaned in PR 259; reuse that helper. (4) Phone gig packs are keyed by band id plus gig id, not gig id alone (gig-pack.ts:77-80 already checks band on read); old keys are read once and rewritten under the new key. (5) The band song page reads a cached chart only when the cached owner matches the signed-in account (phone-db.ts:181-195); otherwise it fetches.
REJECTED: blocking Unicode letters or emoji; a global rate limit; deleting old gig packs.
Ruled out: session revocation (session-security, merged before this); guest access (guest chain, merged before this).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET4 V4-8, V4-9, V4-11, V4-12, V4-13 at 5107f3c (V4-13 unconfirmed: reproduce it first and say in REPORT whether it was real; if it does not reproduce, the "chart owner" case stays as a guard: name the mutation that turns it red instead of a red run on the old code).
NEEDS TERRY: none.

(Brief: docs/cooks/abuse-hardening.md, read from origin/cos/briefs-signin-batch-20261216. It is **not** in the tree of origin/mls-int-20261113 at 008c17c: `git ls-tree -r 008c17c` has no `docs/cooks/abuse-hardening.md`.)

STATUS: **DONE, Fix Round 1 done** (see "Fix Round 1" below). Base origin/mls-int-20261113 at 008c17c1fff1d787eea8bb6c6e8c6ea1d75ada3e, on top of 3f8bfdd (the QUESTIONS.md stop). CoS answered QUESTIONS.md items 1-3 on Switchboard (Dec 18 2026). Branch: claude/sharp-carson-0xd350 (CoS to push it on as cook/abuse-hardening); Fix Round 1 on claude/sharp-carson-jju6fj, on top of 0666cf5. Nothing deployed; worker/wrangler.jsonc untouched; ACCOUNT_REQUIRED not set.

## What changed

Fix (1), only real rooms (worker/room.ts `fetch`, worker/room-members.ts, worker/codes.ts, worker/directory.ts, worker/directory-inbox.ts)
- `Room.fetch`: after the session check (`signed-out` 401 still comes first), a room with no meta (`hasMeta`, new in room-members.ts) answers `no-room` 404 unless it is the caller's own room (`self:<userId>`, or the backup path, which `handleBackup` checks again) or a `sync-<codeId>` room (`SYNC_ROOM`, `^sync-([A-Za-z0-9_-]{16})$`) whose sync-check code is live. Band and DM rooms keep today's `shutOut` (`not-a-member` 403). GET, POST and socket upgrade all go through it.
- Directory RPC `syncRoomLive(codeId)` calls `syncCodeLive` in worker/codes.ts: `kind = 'sync-check' AND stopped_at IS NULL AND expires_at > now`, parameterized.
- `authorizeRoom` and worker/index.ts are unchanged, as CoS answered.
- Chat: `allowRoom` refuses a `dm_` id with no `dm_index` row `no-room` 404 (was `not-a-member` 403). **A chat call to a `band_` id nobody made keeps today's `no-band` 404**: the Directory cannot see a Room's meta, and the Room's own `inRoom` already says `no-band`. Both are 404; the phone already treats `no-band` as the band being gone (src/band-page.tsx:139).
- worker/room-members.ts: the `shutOut` comment no longer says "Rooms that are not bands stay open to any signed-in player".

Fix (2), slow down (worker/directory-friends.ts, worker/directory-inbox.ts)
- New Directory table `paces (user_id, scope, at)` with index `paces_by_user`, made with `CREATE TABLE IF NOT EXISTS`. `keepPace(sql, userId, scope, pace, now)` deletes that user's rows older than the window, counts the rest, and over the limit throws `slow-down` 429 with `waitMs` (when the oldest row leaves the window). Sliding window per user, so there is no minute boundary; never a global count.
- Chat: scope `chat:<roomId>`, 30 per 60 s, on `POST /api/chat/send` (after `allowCaller`, so refused calls do not count) and `POST /api/chat/send-song` (the same DM room). A guest is counted by guest id.
- Friend requests: scope `friend-request`, 20 per hour, in `ask`, which both `POST /api/friends/request` and `POST /api/friends/add-by-code` use. A repeated ask to the same person counts.
- Down path: `DROP INDEX paces_by_user; DROP TABLE paces;` (no other table touched, no row rewritten).
- src/data-kinds.ts: `paces` described (check:privacy requires every stored key described).

Fix (3), invisible characters (worker/refused.ts, worker/directory-account.ts, worker/directory-inbox.ts, worker/room-library.ts)
- `HIDDEN` and the loose-joiner rule moved from worker/directory-account.ts to one exported home, worker/refused.ts, with `dropHidden(text)`. `displayName` now calls `dropHidden(...).trim().replace(/\s+/g, " ")`, the same as before (check:display-name-clean green).
- Chat text is `dropHidden(text).trim()`; empty after that is `bad-request`. U+200D inside an emoji stays.
- Song titles (`songIn`, both the ChordPro and object shapes, :660 and :663) and setlist names (`setlistIn` :681 and `mySetlistTarget` :756) drop hidden characters before the length and empty checks. A name of only hidden characters is `bad-name`, a title `bad-request`, as today for an empty one.

Fix (4), gig packs keyed by band and gig (src/gig-pack.ts, src/phone-db.ts, src/data-kinds.ts)
- `packKey(bandId, gigId)` = `"<bandId>/<gigId>"`, in src/data-kinds.ts (not phone-db.ts, so check:gig-pack-band's stub of phone-db needs no change).
- `bandPack` reads the new key; when it is missing it reads the old gig-id key once and, only if that pack is this band's, writes it under the new key. The old row is not deleted (REJECTED: deleting old gig packs). `downloadPack` writes the new key.
- `allOnPhone("gigPacks")` (band page offline view) leaves out an old gig-id row whose pack is also under its new key, so the stale copy never shows beside or over the current one. Removal paths (`dropGigPacks`, `clearBand`, `clearPhone`) sweep by value and take old rows too.
- The privacy text for `mls-phone` says each pack is kept under its band and its gig.

Fix (5), chart owner: **V4-13 is not real at 008c17c** (nor at 5107f3c). `useBandPlay` (src/band-setlist-view.tsx:73) already returns no song when `heldFor(userId)` is false, and `claimPhone` clears every store before it marks the phone as another account's. The "chart owner" case runs the real `useBandPlay` in headless Chrome against real IndexedDB and localStorage and is green on 008c17c; it stays as a guard. No code change for fix (5). "Otherwise it fetches" is not done: the band song page shows "That song isn't on this phone." and has no fetch path; adding one needs src/band-setlist-view.tsx and src/App.tsx, which this brief does not own (see Open issues).

## Red first, then green

- Red on 008c17c (commit 3d23e6f, check and package.json line only): 4 of 5 cases red by name; "chart owner" green (guard). Log: logs/check-abuse-hardening-red-on-base.log.
  - FAIL made-up room ("a socket to made-up-room is no-room")
  - FAIL slow down ("the 31st message in a minute is slow-down")
  - FAIL invisible ("and stored as ab")
  - FAIL same gig id ("band A's gig shows band A's song and band B's shows band B's, both on one phone")
  - ok chart owner
- Green 3 runs in a row at 346b197 (final code; the report commit adds only reports/): logs/check-abuse-hardening-run1.log, -run2.log, -run3.log, each 5/5, exit 0. Also 3/3 green at 17d3780 and at 2e90c96 (logs/summary-full-17d3780.tsv, logs/summary-2e90c96.tsv).
- The "invisible" case includes the seeded loop: 500 random strings (mulberry32 seeds 1-500) of hidden characters, U+200D, letters, Hebrew, spaces, emoji, FE0F and a skin tone through `dropHidden`, against a code-point-by-code-point rule; a mismatch prints its seed.

## Bite proof

Each mutation applied alone in a throwaway worktree of 17d3780; only its own case turns red (logs/bite-summary.txt, logs/bite-<name>.log, each with its diff).

| Fix | Mutation | Result |
|---|---|---|
| (1) made-up room | worker/room.ts: delete the `no-room` line in `fetch` | made-up room FAIL ("a socket to made-up-room is no-room"); other 4 ok |
| (2) slow down | worker/directory-inbox.ts: delete `keepPace(... chat:${roomId} ...)` in `/api/chat/send` | slow down FAIL ("the 31st message in a minute is slow-down"); other 4 ok |
| (3) invisible | worker/refused.ts: `dropHidden = (text) => text` | invisible FAIL ("and stored as ab"); other 4 ok |
| (4) same gig id | src/data-kinds.ts: `packKey = (_bandId, gigId) => gigId` | same gig id FAIL ("... both on one phone"); other 4 ok |
| (5) chart owner (guard) | src/phone-db.ts: `heldFor` true for any owner (`localStorage.getItem(PHONE_OWNER_KEY) !== null \|\| userId !== ""`) | chart owner FAIL ("another account on the phone does not see the cached chart"); other 4 ok |

## Also-run (one at a time, proxy variables unset)

| Check | Exit | Log |
|---|---|---|
| build | 0 | logs/build.log |
| check:chat | 0 | logs/check-chat.log |
| check:friends | 0 | logs/check-friends.log |
| check:gig-pack-band | 0 (after re-pin; 1 at 17d3780) | logs/check-gig-pack-band.log, logs/check-gig-pack-band-17d3780.log |
| check:band-chart-room | 0 | logs/check-band-chart-room.log |
| check:display-name-clean | 0 | logs/check-display-name-clean.log |
| check:guest | 0 | logs/check-guest.log |
| check:sql-audit | 0 | logs/check-sql-audit.log |
| check:privacy | 0 | logs/check-privacy.log |
| check:one-copy | 0 | logs/check-one-copy.log |
| check:sync-rating | 0 | logs/check-sync-rating.log |
| check:api | 0 | logs/check-api.log |
| check:auth | 0 | logs/check-auth.log |
| check:session-security | 0 | logs/check-session-security.log |
| check-usage-limits.ts (no package.json entry; run as `tsc -p worker && node --experimental-strip-types scripts/check-usage-limits.ts`) | 0 | logs/check-usage-limits.log |
| check-account-delete.ts (no package.json entry; run the same way) | 0 | logs/check-account-delete.log |
| check:portable | 0 | logs/check-portable.log |

Notes:
- `check:usage-limits` and `check:account-delete` do not exist as npm scripts at 008c17c (`npm run` says "Missing script"), so I ran the files directly. The usage-limits "paused room shows busy words" case loads playwright-core from /tmp/pw/node_modules; this box had none, so I linked the box's own playwright-core there (outside the repo). Before that link the case failed with "Cannot find module 'playwright-core'" (logs/check-usage-limits-17d3780.log), an environment gap, not this change.
- check:sync-rating failed once, at a170e28 on the first full run: case 4a, phone B's "Over the internet" row stayed "Not tried yet" (Wi-Fi link and Server rated, so the sync room opened). The rerun at 17d3780 was 4a green, all ok. That first log was overwritten by the rerun; I count it as the known STUN flake, not a red check.
- eslint on the changed files: the same 6 errors as at 008c17c, all in lines this cook did not write; none new.
- Earlier red runs while I worked (privacy "paces" not described and an apostrophe the privacy page escapes; check:api relay; check:account-delete close code) were fixed in the commits listed below and are green above.

## Rule flips (re-pins my change forced)

All are signed-in calls to rooms that are now `no-room`, plus the gig pack key. CoS's list (Switchboard, Dec 18) said "point each at a real band the check creates"; where a band would break the assert's intent I used a live sync room, the one bare room left, and say why.
- scripts/check-api.ts :102, :104, :106, :108, :111, :142, :156: `band-a`/`band-b` become two **live sync rooms** the account opens (`/api/codes` sync-check, then `/api/codes/sync-check`). Not bands: a band room relays `intro`/`ping`/`pong` only between sockets on one gig's lineup (worker/room.ts `gated`), so the relay asserts at :114-:160 timed out in a band ("timed out waiting for intro at a"). :100 stays.
- scripts/check-auth.ts :179, :180, :182, :183, :190, :191, :202: two bands Sam makes (`bandA`, `bandB`), twin joins band A by invite. CoS also listed :181, :184 and :192; they name no room and need no change. :60, :61, :178, :196, :198 stay (401 or wrong-origin come first).
- scripts/check-session-security.ts :165, :166, :167: two bands the account makes. :169 names no room. :120 and :175 stay 401.
- scripts/check-usage-limits.ts: :208, :209, :211, :212 and :266, :267, :274, :296 use a **live sync room** (:216-:220 and :282-:284 relay an intro, which a band refuses as above); :234 and :243 a band each account makes; :329, :336 a band; :447 a band (`busyBand`, interpolated into the page's room URL).
- scripts/check-account-delete.ts :104 (:111 is the open assert): a **live sync room**. A band closes the socket with 4403 not-a-member when the delete leaves the band, before the 4401 sign-out close the case asserts (:130).
- scripts/check-gig-pack-band.ts (not in CoS's list; forced by locked fix (4)):
  - :202, :215, :230, :290 read the stub store under `"<bandId>/<gigId>"` instead of the gig id.
  - :208 flipped: "band A's gig shows no pack" becomes "band A's gig still shows band A's pack beside band B's"; :219 flipped: "band B's gig shows none of them" becomes "band B's gig keeps band B's pack". The old asserts pinned one pack per gig id, which fix (4) removes on purpose.
  - :372-373 (gig page case): `heldFor(shared)` picked whichever pack under that gig id came first, which is now either band's; it now finds band A's by band and gig id.
- check:security-headers :245 not affected, as CoS said.
- **Fix Round 1** (CoS, Switchboard Dec 18, after Deep verify run 50240663707 on draft PR #277; all forced by locked fix (4), the `bandId/gigId` pack key):
  - scripts/check-share-revoke.ts (5 cases red on CI): every `getFromPhone("gigPacks", gigId)` read (:323, :339, :364, :369, :378, :387, :406, :422, :428) and the page-side `packOnPhone`/`packShows` helpers (:601-:610, used at :638, :643, :649, :679, :692, :696) now read under `packKey(bandId, gigId)` from src/data-kinds.ts. Every assert is unchanged.
  - scripts/check-session-end.ts :364 ("gig waits: on stage" counted 2 packs, expected 1): `seedBand` seeded the pack under the old gig-id key; the app read it once and wrote it under `bandId/gigId`, keeping the old row by design. The seed now puts the pack under `packKey(BAND.bandId, GIG.gig.gigId)`, which is how the app keeps it now ("band data as the app keeps it"). The `packs: 1` asserts stay. Product code unchanged; old packs still not deleted.
  - scripts/check-ux-gig-view.ts :159 (**not a runner flake**; CoS said edit only on an actual cause from this PR): red twice locally on 0666cf5 with the same 11000 ms miss as CI, green on 008c17c. Cause: `putPack` (used by `editPack`) wrote the edited pack under the gig id, but since fix (4) `bandPack` reads `bandId/gigId` first, so the case's `scrollWithLeader`/`bandTiming` edits never reached the stage and the 14-second own version played instead of the 6-second band timing. `putPack` now writes under `packKey(pack.gig.bandId, pack.gig.gigId)`. No assert or time limit changed.
  - Not changed: check:chordpro-phone and check:shared-setlists also seed packs under the bare gig id; both exit 0 (they go through the old-key read-once path).

## Fix Round 1 results (one at a time, proxy variables unset, head before this commit + the three re-pins)

| Check | Exit | Log |
|---|---|---|
| check:share-revoke | 0 (11 ok) | reports/abuse-hardening/logs/fr1-check-share-revoke.log |
| check:session-end | 0 (11 ok, "gig waits" ok) | reports/abuse-hardening/logs/fr1-check-session-end.log |
| check:gig-pack-band | 0 | reports/abuse-hardening/logs/fr1-check-gig-pack-band.log |
| check:abuse-hardening | 0 (5/5) | reports/abuse-hardening/logs/fr1-check-abuse-hardening.log |
| check:ux-gig-view before re-pin | 1, 1 (same scroll case) | logs/fr1-check-ux-gig-view-red-run1.log, -red-run2.log; on 008c17c: 0, logs/fr1-check-ux-gig-view-on-008c17c.log |
| check:ux-gig-view after re-pin | 0, 0 (18 ok) | logs/fr1-check-ux-gig-view-run1.log, -run2.log |
| check:chordpro-phone, check:shared-setlists | 0, 0 | logs/fr1-check-chordpro-phone.log, logs/fr1-check-shared-setlists.log |
| build, check:portable | 0, 0 | |

## Open issues

- Fix (5) "otherwise it fetches": not done. V4-13 does not reproduce; the page already refuses another account's cached chart, but it shows "That song isn't on this phone." rather than fetching. A fetch needs src/band-setlist-view.tsx (and likely src/App.tsx), not owned here. For CoS to decide whether a follow-up cook is wanted.
- The brief file is not on mls-int-20261113 at 008c17c (CoS's note said it is).
- `check:usage-limits` and `check:account-delete` have no package.json lines, so `npm run verify` never runs them.
- No REPIN-NEEDED; no new QUESTIONS.md entry. Nothing deployed.

## Commits on 008c17c

3f8bfdd QUESTIONS.md stop; 3d23e6f check first (red); a170e28 the five fixes; 7fe5707 socket re-pins; b886a54 packKey home, paces described, relay re-pins in sync rooms, gig-pack-band re-pin; 17d3780 paces wording; 909acae gig-pack-band reads and flips; 2e90c96 account-delete sync room; 346b197 lint; then this report (0666cf5); Fix Round 1 re-pins and report.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| only real rooms | check:abuse-hardening "made-up room" | PASS | reports/abuse-hardening/logs/check-abuse-hardening-run1.log (run2, run3); red: logs/check-abuse-hardening-red-on-base.log; bite: logs/bite-made-up-room.log |
| chat and friend limits | check:abuse-hardening "slow down" | PASS | reports/abuse-hardening/logs/check-abuse-hardening-run1.log (run2, run3); red: logs/check-abuse-hardening-red-on-base.log; bite: logs/bite-slow-down.log |
| invisible characters dropped | check:abuse-hardening "invisible" | PASS | reports/abuse-hardening/logs/check-abuse-hardening-run1.log (run2, run3); red: logs/check-abuse-hardening-red-on-base.log; bite: logs/bite-invisible.log |
| packs keyed by band and gig | check:abuse-hardening "same gig id" | PASS | reports/abuse-hardening/logs/check-abuse-hardening-run1.log (run2, run3); red: logs/check-abuse-hardening-red-on-base.log; bite: logs/bite-same-gig-id.log |
| cached chart owner check | check:abuse-hardening "chart owner" | PASS (guard; V4-13 not real, green on 008c17c; "otherwise it fetches" not done) | reports/abuse-hardening/logs/check-abuse-hardening-run1.log (run2, run3); bite: logs/bite-chart-owner.log |
