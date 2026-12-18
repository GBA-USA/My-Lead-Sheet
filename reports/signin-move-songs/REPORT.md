# REPORT: signin-move-songs

## HANDOFF
GOAL: A person who used the app with no account and then signs up or signs in on that phone is asked before the songs and setlists already on the phone become the account's; until they say yes those songs stay on the phone and go nowhere.
DECIDED: Opus high (storage and backup). Today `backupOn(account)` in src/backup.ts takes every own song, setlist and per-song setting with no entry in `leadSheetsLeftBy` as the new account's, and the first `syncBackup` uploads it. New rule: when `backupOn` runs on a phone with no backup state and the phone holds own songs or setlists with no `leadSheetsLeftBy` entry, it first marks them, and their per-song settings, as left by the reserved holder `phone`, using the same `[holder, print]` pair `leave` writes, and only then calls `arrive(account)`. `leftByOthers` in src/storage.ts then already keeps them out of the account's backup and out of My Songs on a per-account server. The account sheet gains one step, the ask, shown once the account is set and marks held by `phone` exist: "Move 12 songs and 2 setlists from this phone into your account?" with Move them and Not now (counts are real; a count of zero is not named). Move them removes the `phone` marks, the way `arrive` removes an account's own, and starts a backup; the songs show at once. Not now closes the step and changes nothing; the account screen then keeps a row, "12 songs from before your account", with Move them. A song edited after it was marked is the editor's by the existing print rule. Phone-level settings (`leadSheetsTextScale`, keep awake) are not marked and not asked about. Built-in songs nobody edited are not counted. The rule is the same whether `ACCOUNT_REQUIRED` is on or off. A second account that signs in while `phone` marks remain is asked too; whoever taps Move them first takes them. The ask is shown on the `account` step (not a new `data-step`), so `signUp` in scripts/app-page.ts still reaches `account` and closes the sheet; the songs stay waiting (as Not now).
REJECTED: moving anything without the tap (Terry decision 5); deleting anything on either answer; uploading the songs "for safety" before the answer; asking again on every launch after Not now (the row is the reminder); deciding which songs are "the same" by title or content.
Ruled out: the wall itself (cook signin-wall, merged before this); session-end handling (session-end-keep-data); what an account leaves when it signs out (`leave` for real accounts stays as it is); the Worker (no route or table changes); src/App.tsx.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md section 4.3; Terry decision 5, Dec 15 2026; re-read `backupOn`, `arrive`, `leave`, `syncBackup` in src/backup.ts, `leftByOthers`, `withoutOthers`, `forgetAccountHere` in src/storage.ts and `AccountSheet` in src/account.tsx at your start head.
NEEDS TERRY: none. Terry skipped Q7 (card t1962s8884, Dec 16 2026 10:16 AM ET), so the default stands: Not now only leaves the songs on the phone, never deleted, and the account-screen row keeps offering them until one account taps Move them; a second account on the same phone is asked too, and whoever taps Move them first takes them.

(Brief: docs/cooks/signin-move-songs.md on cos/briefs-signin-batch-20261216 at 7a6ffe6, file last changed at 3dd1d8a.)

STATUS: **STOPPED at REPIN-NEEDED** (brief Rules, step 6). The build is done, check:move-songs is 16 of 16 green three runs in a row with 500 seeded phones, every case has a bite, and the listed Rule flips sites are re-pinned and green. Four checks outside the Rule flips list turn red with this change and are green on the base; each needs the same one-line setup flip (tap Move them after the first sign-in over songs made before the account). I did not edit them. CoS decides the next step.
Base: origin/mls-int-20261113 at 109bb1cdbc5fedd642627f9e551e2183c2ea81f0. Branch: claude/sharp-carson-uxac6e (this session can push only to its claude/* branch; CoS to push it on as cook/signin-move-songs).

## STOP: REPIN-NEEDED (4 checks)

All four are the brief's "first sign-in over songs already on the phone" pattern (CoS note 4): the case makes songs with no account, signs in, and expects them in the account's backup or list. Under the new rule they wait for Move them. The fix the brief allows at a listed site is one line: tap Move them (`movePhoneSongs()`, or the account screen's Move them) right after the sign-in. None is in the Rule flips list, so none is edited.

- `REPIN-NEEDED check:my-songs-per-account:547 (:542 on 109bb1c) "A sees the phone's old song and A's own"` (case "hold tip across an account switch"): Porch Light is added with no account in the guest case (:507), then `page.signUp("Al Bass Two")` (:538) closes the sheet, which counts as Not now, so Porch Light waits and A's per-account My Songs does not list it. Outside the owned range (271-329). Fix: after `signUp`, open Account and tap Move them (as done in check:setlist-builder's `ensureSignedIn`). Red here (logs/check-my-songs-per-account.flip.log); green on 109bb1c (logs/check-my-songs-per-account.base.log).
- `REPIN-NEEDED check:chordpro-phone:525 phoneA.backupOn("acct-p6")` (case P6): song 901 is taken in from the old-shape key with no account, so it waits; phone B never pulls it ("Phone B reads pulled old-shape song"). Fix: `phoneA.movePhoneSongs()` after :525. Not owned. Red here (logs/check-chordpro-phone.flip.log).
- `REPIN-NEEDED check:new-song:391 app.backupOn(userId)` (case 4, "an own song survives reload and backs up and restores with the account"): the song is made before `createAccount`, so it waits and the wiped phone does not get it back ("the own song is back, under its id"). Fix: `app.movePhoneSongs()` after :391. Not owned. Red here (logs/check-new-song.flip.log).
- `REPIN-NEEDED check:share-follow:950 app.backupOn(userId)` (case "an old-shape phone reuses a deleted setlist id once ..."): Newest Old Set is made before the account, so it waits and phone B does not get it ("phone B has Newest Old Set"). Fix: `app.movePhoneSongs()` after :950 (and the case's `App` type at :923 gains `movePhoneSongs(): boolean`). Not owned. Red here (logs/check-share-follow.flip.log).

Not run, so not known: the full `npm run verify`. I ran the briefed also-run list, every check that calls `backupOn` (grep), and every `signUp` caller whose file writes `leadSheetsLibraryV2`, `addOwnSong`, `+ Add a song` or an import before its first `signUp` (14 checks, list under Also run). Other `signUp` callers that seed songs in a way that grep missed may flip the same way; CI Deep verify is the gate.

Not mine (red on 109bb1c in this box, same place): check:library-consistency's browser cases ("the browser cases could not run: timed out waiting for the end of Create account"), so its flip site 418-423 (now :370-375, "switch on, condition 4" on screen, which expects Night Owl, added before `signUp`, in A's My Songs) was never reached. It will most likely need the same Move them tap once its browser cases run; I did not edit it blind. check:song-info and check:song-notes stop at the same sign-up timeout (see Also run).

## What changed

| File | Change |
|---|---|
| src/backup.ts | `backupOn`: with no backup state, `markPhone()` before `arrive(account)`; after `writeState`, `askPhone(account)` when anything waits. The early return for the same account stays, so a returning session marks nothing. `markPhone()`: own songs and setlists with no `leadSheetsLeftBy` entry, and those songs' per-song settings with no entry, get `[phone, print]`. `movePhoneSongs()`: drops every `phone` mark; brings back `leadSheetsSetAside.phone` (a song under its own id where free, else under `freeOwnId` with its settings; phone setlists, set aside or still in the library, follow moved songs via `setlistWithSongMoved`; anything still blocked stays set aside); snapshots every key it writes and puts them back if the browser refuses a write, then returns false. Never deletes. |
| src/storage.ts | `PHONE_HOLDER = "phone"` (account ids are ULIDs, so it never names an account), `phoneAskFor` / `askPhone` / `dropPhoneAsk` (page-load state: who the sheet asks; no new localStorage key), `waitingOnPhone()` (songs and setlists held by `phone` with a matching print, plus those set aside under `phone`). |
| src/account.tsx | `MOVE_WORDS` (the ask, the row, the refusal words). On the `account` step, while `phoneAskFor()` is this account and something waits, the step shows the ask (title "Songs on this phone", the counts, "Not now leaves them on this phone. Nothing is deleted.", Move them, Not now); `data-step` stays `account`. Not now and closing the sheet on the ask (✕, Escape, backdrop, an invite's auto-close) drop the ask. Otherwise the account screen shows the row "N songs and M setlists from before your account" with Move them. Move them calls `movePhoneSongs()` then `syncBackup()`; a refused write keeps the ask and shows the refusal words. The sheet re-reads on every storage change. |
| src/data-kinds.ts | `leadSheetsLeftBy` line: adds "Also notes the songs and setlists made on this phone before any account, until you move them into an account." |
| scripts/check-move-songs.ts | New, 16 cases (below). |
| package.json | `check:move-songs`. |
| scripts/check-my-songs-per-account.ts, check-backup.ts, check-account-library.ts, check-library-consistency.ts, check-setlist-builder.ts, check-delete-account-wipe.ts | Rule flips only (below). |

Not changed: src/App.tsx, worker/ (wrangler.jsonc `ACCOUNT_REQUIRED` stays `""` in env.test and env.production; check:move-songs prints both), scripts/app-page.ts, src/account.css (the step uses the sheet's own classes).

Notes on edges:
- Ask timing. The ask shows on the next `account` step after a `backupOn` that switched accounts in this page load (the sheet's own sign-up or sign-in, a Google return, the launch probe, a Preview account). A relaunch never asks; the row is the reminder. A walled phone signs in from the wall sheet, which unmounts as the account arrives, so it sees the ask the next time it opens Account in that page load, otherwise the row.
- An account's song edited while signed out keeps the existing print rule (it has a `leadSheetsLeftBy` entry, so `markPhone` does not touch it, and it goes to the next account that signs in, as before). Only songs with no entry are "made with no account". Called out in case CoS wants it named in the plan.
- `forgetAccountHere` and `leadSheetsSetAside.<account>` never treat `phone` as an account: Delete account leaves `phone` items and `leadSheetsSetAside.phone` alone ("delete account" case, bite M8).

## Rule flips (each re-pinned only where this change turned it red; each a Move them tap at a first sign-in over songs made before the account)

| Check:site | Was | Now | Why |
|---|---|---|---|
| check:my-songs-per-account:281-283 (Dee's own phone, inside 271-329) | `deeOwn.signIn(dee)` then "Dee's backup holds Dee's song 30" | + `movePhoneSongs()` and a sync before that assert | Song 30 is made before Dee's account. |
| check:my-songs-per-account:295-298 (271-329) | "the first account to sign in keeps both old songs" | asserts the first account is asked about 2 songs (`waitingOnPhone`), taps Move them, then "... keeps both old songs after Move them" | The brief's named flip. "hidden from the second" and "still in storage", and :314 "both signed out: the samples only", unchanged and green. |
| check:backup:162, :303, :315, :357, :376, :387 | first sync of phones A, the iPhone, the Android, the iPad, E and F uploads their songs | + `check(app.movePhoneSongs(), "<phone> taps Move them ...")` right after each `backupOn`, before the first sync | The old rule "The first sync uploads everything" for a phone with unmarked songs (listed in the brief). Every assert after it is unchanged. |
| check:account-library:517 | phone A's first sync holds its songs and setlists | + `expect(app.movePhoneSongs(), ...)` after `backupOn` | First sync over a phone library (listed). |
| check:library-consistency:195, :204 | Bea's and Al's first backups hold the songs made on the browser | + Move them and a sync after each `signIn` | Listed (255-265 at 106e0cd). |
| check:setlist-builder:1567-1575 (`ensureSignedIn`) | `signUp("Sam Builder")` then B12/B16 expect the check's songs on Phone B | after `signUp`, opens Account and taps Move them, then ✕ | CoS note 4: a `signUp` caller that expects earlier songs in the backup. B13 (2128-2228) and :2515 stay green untouched. |
| check:delete-account-wipe:562-566 (seeded loop's `switchTo`) | `backupOn(next)` | + `app.movePhoneSongs()` | The loop's ownership model is "a signed-out change belongs to the next account"; tapping Move them at once keeps that model. :336 and :428 stay green untouched. The new no-account rule with Delete account is covered by check:move-songs "delete account". |

## check:move-songs: red first, then green

Cases: asked first; move them; not now (10 fake minutes as 10 timer syncs, 3 visibility changes as hide+show syncs, a relaunch, then Move them from the row); edited after Not now; built-ins only; account has songs (same ids); second account; delete account; same account back (session ended, same account signs back in); refused write (model); seeded loop of 500 phones through the real `backupOn`, Move them or Not now and a sync against a stand-in backup room, printing the failing seed; ask on screen (sign-up in Chrome, the ask on the `account` step, closing the sheet is Not now, the row after a reopen and a relaunch, Move them lists and backs them up, read from the request bodies); no ask on screen; refused write on screen (`Storage.prototype.setItem` throws: the ask stays and says so); screens (the ask and the row at 360/390/768/1024/1280 px, day and stage themes: Move them and Not now at least 44 px, one line each at 360 px, no sideways scroll, no gradient, glow or backdrop blur); the screens raised no errors.

- Red on 109bb1c (commit 3671054, check only): **14 of 16 red by name** (logs/check-move-songs.red-on-base.log). Green on base: "no ask on screen" (the base shows no ask anywhere) and "the screens raised no errors".
- Green, 3 runs in a row with 500 phones: 16 of 16, 16 of 16, 16 of 16, exit 0 each (logs/check-move-songs.green1.log, green2.log, green3.log).

## Bite proof (each mutation applied alone in a clean worktree at da9639e, check:move-songs with 500 phones, then reverted; logs/bite.*.log)

| Mutation | Cases turned red |
|---|---|
| M1 skip the `phone` marking (the brief's named one, for "0 backup requests before the tap") | 12: asked first, move them, not now, edited, account has songs, second account, delete account, refused write, seeded loop, ask on screen, refused write on screen, screens |
| M2 Move them keeps the `phone` marks | 8: move them, not now, second account, same account back, refused write, seeded loop, ask on screen, refused write on screen |
| M3 a sync carries what `phone` holds | 9: asked first, move them, not now, edited, account has songs, second account, refused write, seeded loop, ask on screen |
| M4 a `phone` mark ignores later edits | 1: edited after Not now |
| M5 ask even when nothing waits | 3: built-ins only, second account, seeded loop |
| M6 Move them puts set-aside songs back on the account's ids | 2: account has songs, seeded loop |
| M7 sign-out takes the `phone` marks as the account's | 1: second account |
| M8 Delete account takes `phone` songs as the deleted account's | 1: delete account |
| M9 mark again when the same account comes back | 1: same account back |
| M10 a refused write still reports Move them done | 2: refused write, refused write on screen |
| M11 buttons 30 px | 1: screens |
| M12 the ask never shows | 3: ask on screen, refused write on screen, screens |

## Also run (proxy variables unset, one at a time under `flock /tmp/mls-auth-checks.lock`)

Final tree (with Rule flips):

| Check | Exit | Note | Log |
|---|---|---|---|
| build | 0 | | logs/build.first.log |
| check:backup | 0 | after Rule flips (1 before: the first-sync cases) | logs/check-backup.flip.log |
| check:account-library | 0 | after Rule flips (1 before) | logs/check-account-library.flip.log |
| check:my-songs-per-account | 1 | REPIN-NEEDED :547 (hold tip); 271-329 green after its flips; 0 on 109bb1c | logs/check-my-songs-per-account.flip.log, .base.log |
| check:library-consistency | 1 | only "the browser cases could not run: timed out waiting for the end of Create account", the same on 109bb1c; all model cases green after Rule flips | logs/check-library-consistency.flip.log, .onbase.log |
| check:setlist-builder | 0 | after Rule flip (B12, B16 red before) | logs/check-setlist-builder.flip.log |
| check:headless-edit | 0 | HE5 untouched | logs/check-headless-edit.first.log |
| check:delete-account-wipe | 0 | after Rule flip (seeded loop red before) | logs/check-delete-account-wipe.flip.log |
| check:storage | 0 | | logs/check-storage.first.log |
| check:privacy | 0 | the reworded `leadSheetsLeftBy` line passes | logs/check-privacy.first.log |
| check:signin-wall | 0 | | logs/check-signin-wall.first.log |
| check:session-end | 0 | | logs/check-session-end.first.log |
| check:one-copy | 0 | | logs/check-one-copy.first.log |

Every other check that calls `backupOn` (grep):

| Check | Exit | Note | Log |
|---|---|---|---|
| check:chordpro-phone | 1 | REPIN-NEEDED :525; 0 on 109bb1c | logs/check-chordpro-phone.flip.log, .onbase.log |
| check:new-song | 1 | REPIN-NEEDED :391; 0 on 109bb1c | logs/check-new-song.flip.log, .onbase.log |
| check:share-follow | 1 | REPIN-NEEDED :950; 0 on 109bb1c | logs/check-share-follow.flip.log, .onbase.log |

`signUp` callers whose file seeds songs before its first `signUp` (grep scan):

| Check | Exit | Note |
|---|---|---|
| check:hold-band-songs, check:hold-my-songs, check:hold-setlists, check:import-setlist, check:list-rows, check:metronome-start, check:saved-links, check:send-song, check:setlist-band-refs, check:shared-setlists, check:tab-retire, check:ux-collapse-everywhere | 0 each | logs/check-<name>.scan.log |
| check:song-info, check:song-notes | 1 each | "timed out waiting for the end of Create account", the same on 109bb1c (logs/check-<name>.onbase.log), so their cases after sign-up were not reached here |

Summaries: logs/also.first.summary (before the flips), logs/also.flip.summary, logs/also.scan.summary, logs/bites.summary.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| asked before anything moves | check:move-songs "asked first" (0 requests carry the songs) and "ask on screen" | PASS | reports/signin-move-songs/logs/check-move-songs.green1.log |
| yes moves them and backs them up | check:move-songs "move them" | PASS | reports/signin-move-songs/logs/check-move-songs.green1.log |
| no leaves them on the phone, offered later | check:move-songs "not now" | PASS | reports/signin-move-songs/logs/check-move-songs.green1.log |
| nothing lost on either answer | check:move-songs seeded loop, 500 phones | PASS | reports/signin-move-songs/logs/check-move-songs.green1.log |
| an account with songs of its own merges safely | check:move-songs "account has songs" | PASS | reports/signin-move-songs/logs/check-move-songs.green1.log |
| a second account and a deleted account | check:move-songs "second account" and "delete account" | PASS | reports/signin-move-songs/logs/check-move-songs.green1.log |
| a returning session is not asked | check:move-songs "same account back" | PASS | reports/signin-move-songs/logs/check-move-songs.green1.log |
| the step fits, 44 px, light and dark | check:move-songs "screens" | PASS | reports/signin-move-songs/logs/check-move-songs.green1.log |
| no other check turns red | also-run list and the scan | FAIL: 4 REPIN-NEEDED above | reports/signin-move-songs/logs/ |

## Fix Round 1 (PR #275, Deep verify run 50201675679)

Built on 48f2a19 with its 4 commits kept as ancestors (no rebase). Only the 9 edits CoS listed; no assertion removed or loosened.

**Comment fix (1):** src/backup.ts:502 `markPhone` comment now says "plan decision 5" instead of naming the owner (check:portable). No logic change.

**Approved re-pins (8), test setup only, each logged with a `Re-pin (signin-move-songs fix round 1)` comment:**

| Check | Site | Setup added |
|---|---|---|
| check:my-songs-per-account | after `signUp("Al Bass Two")` (hold tip case) | open Account, tap Move them, close |
| check:chordpro-phone | P6, after `phoneA.backupOn("acct-p6")` | `phoneA.movePhoneSongs()` |
| check:new-song | case 4, after the first `app.backupOn(userId)` | `app.movePhoneSongs()` |
| check:share-follow | `App` type gets `movePhoneSongs`; after phone A `app.backupOn(userId)` | `app.movePhoneSongs()` |
| check:library-consistency | after `signUp("Al Bass")` | open Account, tap Move them, close |
| check:lyric-edit | `signInPassword` gains `movePhoneSongs = false`; phone A in L12 and L13 passes true | tap Move them on the account step before ✕ |
| check:settings-panel | new `passMoveAsk`, before P24's Sign out, P24's "Bo on the sheet's account step" and P9's Sign out | tap Not now on the ask |
| check:save-on-exit | `signOutHere` | tap Not now on the ask before looking for Sign out |

Untouched: scripts/check-sync-rating.ts, worker/, wrangler.jsonc, src/storage.ts, src/account.tsx, src/data-kinds.ts, package.json, scripts/check-move-songs.ts.

**Exit codes (proxy variables unset, one at a time; logs/*.fix1.log):** build 0, check:portable 0, check:move-songs 0 (16/16), check:chordpro-phone 0, check:new-song 0, check:share-follow 0, check:my-songs-per-account 0, check:lyric-edit 0 (L1-L24, G1-G3), check:settings-panel 0, check:save-on-exit 0, check:library-consistency 1: the sandbox-only "timed out waiting for the end of Create account" (workers.cloudflare.com unreachable here), the same as on 109bb1c, so the re-pinned lines are not reached locally; CI runs it.
