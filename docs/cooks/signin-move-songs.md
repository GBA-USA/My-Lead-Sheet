/pstack:poteto-mode

## HANDOFF
GOAL: A person who used the app with no account and then signs up or signs in on that phone is asked before the songs and setlists already on the phone become the account's; until they say yes those songs stay on the phone and go nowhere.
DECIDED: Opus high (storage and backup). Today `backupOn(account)` in src/backup.ts takes every own song, setlist and per-song setting with no entry in `leadSheetsLeftBy` as the new account's, and the first `syncBackup` uploads it. New rule: when `backupOn` runs on a phone with no backup state and the phone holds own songs or setlists with no `leadSheetsLeftBy` entry, it first marks them, and their per-song settings, as left by the reserved holder `phone`, using the same `[holder, print]` pair `leave` writes, and only then calls `arrive(account)`. `leftByOthers` in src/storage.ts then already keeps them out of the account's backup and out of My Songs on a per-account server. The account sheet gains one step, the ask, shown once the account is set and marks held by `phone` exist: "Move 12 songs and 2 setlists from this phone into your account?" with Move them and Not now (counts are real; a count of zero is not named). Move them removes the `phone` marks, the way `arrive` removes an account's own, and starts a backup; the songs show at once. Not now closes the step and changes nothing; the account screen then keeps a row, "12 songs from before your account", with Move them. A song edited after it was marked is the editor's by the existing print rule. Phone-level settings (`leadSheetsTextScale`, keep awake) are not marked and not asked about. Built-in songs nobody edited are not counted. The rule is the same whether `ACCOUNT_REQUIRED` is on or off. A second account that signs in while `phone` marks remain is asked too; whoever taps Move them first takes them. The ask is shown on the `account` step (not a new `data-step`), so `signUp` in scripts/app-page.ts still reaches `account` and closes the sheet; the songs stay waiting (as Not now).
REJECTED: moving anything without the tap (Terry decision 5); deleting anything on either answer; uploading the songs "for safety" before the answer; asking again on every launch after Not now (the row is the reminder); deciding which songs are "the same" by title or content.
Ruled out: the wall itself (cook signin-wall, merged before this); session-end handling (session-end-keep-data); what an account leaves when it signs out (`leave` for real accounts stays as it is); the Worker (no route or table changes); src/App.tsx.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md section 4.3; Terry decision 5, Dec 15 2026; re-read `backupOn`, `arrive`, `leave`, `syncBackup` in src/backup.ts, `leftByOthers`, `withoutOthers`, `forgetAccountHere` in src/storage.ts and `AccountSheet` in src/account.tsx at your start head.
NEEDS TERRY: none. Terry skipped Q7 (card t1962s8884, Dec 16 2026 10:16 AM ET), so the default stands: Not now only leaves the songs on the phone, never deleted, and the account-screen row keeps offering them until one account taps Move them; a second account on the same phone is asked too, and whoever taps Move them first takes them.
Context budget: 300K, reason: storage and backup paths, 9 checks, a seeded loop.
Changes: a first sign-in on a phone that holds no-account songs no longer backs them up by itself; a new step in the account sheet asks; a new row on the account screen while songs wait. No new localStorage key: the holder `phone` is a new value inside `leadSheetsLeftBy`.

## Owned files
src/backup.ts, src/storage.ts, src/account.tsx, src/account.css (only if the step needs a rule the sheet does not have), src/data-kinds.ts (reword the `leadSheetsLeftBy` line: it also notes songs made before any account, until the player moves them), scripts/check-my-songs-per-account.ts (271-329 only), new scripts/check-move-songs.ts, package.json (one line).

## Rule flips
At 106e0cd one case names the silent move and flips: scripts/check-my-songs-per-account.ts 271-329 "songs before the switch: kept for the first account that signs in, hidden from the second, and still in storage". "Kept for the first account that signs in" becomes: the first account is asked, and they are kept for it after Move them; "hidden from the second" and "still in storage" stay (the :314 assert "both signed out: the samples only" stays). A word grep of every scripts/check-*.ts for "made signed out", "before signing in", "first sign-in keeps", "moves into" and "adopt" finds no other song case; its one hit, scripts/check-personal-settings.ts:49 ("a first sign-in keeps what the player set while signed out"), is about Settings defaults in `leadSheetsPersonal` and must not change. Cases that walk a first sign-in over songs already on the phone, to run first and flip only if this change turns them red, only the assert it forces, each logged: scripts/check-my-songs-per-account.ts 488-529 "guest unchanged: a phone that never signed in ... keeps its old songs" (the old songs must still be on the phone; no flip expected); scripts/check-setlist-builder.ts 2128-2228 "B13 signed out, and a shared phone" and :2515 ("this case runs signed out, after B13"); scripts/check-headless-edit.ts 245-291 "HE5 ... signed out: the reload restore works with no account"; scripts/check-backup.ts (its first-sync cases: "The first sync uploads everything" is the old rule for a phone with unmarked songs); scripts/check-account-library.ts (first sync over a phone library, model level); scripts/check-library-consistency.ts 255-265 and 418-423; scripts/check-delete-account-wipe.ts 336 and 428 (`forgetAccountHere` must not remove what `phone` holds). Storage keys to grep in every check before you finish: `leadSheetsLeftBy`, `leadSheetsBackupV2`, `leadSheetsSetAside`, `leadSheetsLibraryV2`. Shared helpers that sign in over an existing library: `signUp` in scripts/app-page.ts (59 callers; a caller that adds a song before signing up now meets the ask: it must tap Move them or Not now, and which one is that case's choice to log). Anything else red: `REPIN-NEEDED <check>:<line> <reason>` and stop.

## Required test cases
- 3 own songs and 1 setlist made with no account, then sign up: the ask names 3 songs and 1 setlist; before any tap, 0 backup requests carry them (read the request bodies) and My Songs does not list them on a per-account server.
- Move them: the 3 songs and the setlist are listed at once, the next backup carries them, and a second phone on the account gets them.
- Not now: nothing uploaded after 10 fake minutes and 3 visibility changes; the row on the account screen names the count; Move them from the row works later, after a relaunch too.
- A song edited after Not now: it is the account's and backs up; the other 2 still wait.
- No own songs (only built-ins): no ask, no row.
- Sign in to an account that already has songs, on a phone with no-account songs: the ask; Move them merges without replacing any of the account's songs (ids do not collide; `takeInOldLibrary`'s rule).
- Sign out after Not now, a second account signs in: asked; it moves them; the first account signing back in sees none of them and no ask.
- Delete account after Not now: the waiting songs are still on the phone, still waiting.
- A session that ends and the same account signs back in (session-end-keep-data): no ask, nothing re-marked.
- The ask and the row at 360/390/768/1024/1280 px, light and dark: both buttons 44 px, each on one line at 360 px.
### Tests the reviewer will expect
- A seeded loop of 500 phones with random mixes of own, built-in, edited-built-in and left-by-an-account items through the real `backupOn`, Move them or Not now, and a sync: nothing is uploaded before the tap, nothing is lost after it; print the failing seed.
- Happy path and one failure: the browser refuses a storage write during Move them; the ask stays and says so.
- UI: five widths, light and dark; theme tokens only; no gradients, glows, glassy panels or card stacks.
- Also run: build, check:backup, check:account-library, check:my-songs-per-account, check:library-consistency, check:setlist-builder, check:headless-edit, check:delete-account-wipe, check:storage, check:privacy (auth-family ones one at a time).
- Bite proof: the mutation that turns each case red (for "0 backup requests before the tap": skip the `phone` marking).

## Evidence checklist
| Objective | One proof |
|---|---|
| asked before anything moves | check:move-songs "asked first" (0 requests carry the songs) |
| yes moves them and backs them up | check:move-songs "move them" |
| no leaves them on the phone, offered later | check:move-songs "not now" |
| nothing lost on either answer | check:move-songs seeded loop, 500 phones |
| an account with songs of its own merges safely | check:move-songs "account has songs" |
| a second account and a deleted account | check:move-songs "second account" and "delete account" |
| a returning session is not asked | check:move-songs "same account back" |
| the step fits, 44 px, light and dark | check:move-songs "screens" |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/signin-move-songs worktree off origin/mls-int-20261113, after signin-wall has merged. Before starting, read context/INDEX.md (your laptop's cooks\context\INDEX.md, read only) and open only what this job needs. Never push, deploy, run wrangler, or touch Live, main, Brian's repo or Cloudflare Access. No secrets. Real data is in the account's backup; localStorage is this phone's copy (CLAUDE.md Top rule 2). Sharing and "same song" are judged by ids, never by content (Top rule 5). Theme tokens only, 44 px hit boxes, one line at 360 px, light and dark; no gradients, glows, glassy panels or card stacks; screen words through the messages map, no internal labels. Commit the new check first; each case red on the old code by name, then green 3 runs. Re-pin only the Rule flips sites above, only the assert your change forces, each logged under Rule flips in REPORT; any other red check: `REPIN-NEEDED <check>:<line> <reason>` and stop. If the code raises a product question, write it in QUESTIONS.md, commit, and stop. Named checks only, through `q`. Report: reports/signin-move-songs/REPORT.md.
