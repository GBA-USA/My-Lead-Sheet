## HANDOFF
GOAL: A session that ends under the player (any 401) keeps every song, draft and band copy on the phone, never turns the app to Guest, and sends the player to sign-in once a signal is back; after sign-in everything syncs.
DECIDED: Opus high. One "session ended" path in src/account.tsx replaces remember(null) for every 401 (backup 401 in src/backup.ts syncBackup and App.tsx runBackup, launch and retry /api/me, the onSignedOut props App.tsx passes down, and useInbox's sign-out callback). It keeps the mark, the backup state and the band data (no backupOff, no clearPhone), stores a persistent "session ended" key, and stops backup and other signed-in requests until sign-in. Offline, the app opens as that account from the phone and saves edits there. Online, the sign-in screen opens. Only the session-ended sign-in screen cannot be closed; a no-mark visitor still closes it as today (CLAUDE.md "Never trapped"). Its Sign out needs no signal or server call and does what a tapped Sign out does today. The sign-in sheet's own 401s take the session-ended path too: its opening GET /api/me refusal (AccountSheet first effect, `if (signedOut) onAccount(null)`) and `run`'s signed-out catch (`signedOutHere`). Only a tapped Sign out, Delete account, and a 200 /api/me that names no account (account: null, from the launch, a retry or the sheet's opening call; check:gig-plan-record 702-709) sign out as today (today that runs backupOff and remember(null), which clears the mark and band data). Evidence (106e0cd): GET /api/me calls signedIn (worker/directory-account.ts:402-403), which throws 401 signed-out when the cookie is missing, tampered with or past its 90 days (worker/session.ts:42-51) or revoked by a session_version bump from Sign out everywhere, a password change or Delete account (worker/directory-http.ts:35-37, 44-46; worker/directory-account.ts:190-193; worker/account-delete.ts:56). accountView always returns an account object (worker/directory-account.ts:180-182), and no Worker or Functions code returns account: null, so a 200 account: null is only the test shim in check-gig-plan-record (scripts/check-gig-plan-record.ts:565); that pin stays as today. clearPhone moves from the 401 to the moment a different account signs in over the kept mark. While a gig or live screen (#/gig, live routes) is open, the sign-in screen waits and opens when the player leaves it. The sheet's "You're signed out. Sign in again." line is not shown on this path. Same account signs in: pending changes back up. Another account signs in: today's rules (first account's songs hidden, band data cleared). The session-ended state needs both the key and a kept account mark; a key with no mark is removed and ignored (no-mark rules apply). Any account answer while the session-ended state holds (a sheet sign-in, or a launch or retry /api/me 200) ends it: the same account removes the key and backs up; a different account, or a kept mark of "1" (older builds, names no account), runs clearPhone first. With no session-ended state an account answer runs no clearPhone, as today (a launch 200 over a "1" mark and a no-mark sign-in wipe nothing). If the signal drops while the session-ended sheet is open, the sheet closes and the app runs from the phone as an offline launch does; it opens again when the signal is back (still after any gig or live screen). Sign out everywhere from another phone is a session end like any 401. A 401 that arrives while a Delete's answer is lost (deleteAccount, deleteUnansweredFor) leaves the sheet on Delete account; Delete again still wipes that account's data as today. Tapped Sign out and Delete account's own path (account.tsx deleteAccount) work as today.
REJECTED: any "signed out" notice (Terry t1918u); clearing or hiding data on a 401; retries without a cap; changing the no-mark startup probe.
Ruled out: required sign-in for new users and guest changes (later cooks of COS-248); per-screen 401 words in files this brief does not own (send-song, song-notes, shared-by-me, library-lists holds, band-library, gig-setlist-pick, sync-bandmate, share-sync): leave them as they are and list them in REPORT for a later cook. Any onSignedOut they call takes the new path through App.tsx.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET3 V3-5 (/workspace/groovist-qa-2026-12-14/VET3.md; backup 401 catch at src/backup.ts:459-463, App.tsx:110); Terry decisions Dec 15 7:14-7:26 PM ET; re-read at your start head (106e0cd or later).
NEEDS TERRY: none. Terry go Dec 15 2026 7:26 PM ET (pt1923u, "Run it"). Q1 confirmed by Terry (card t1923s8733, 8:10 PM ET): the sign-in screen waits until they leave the stage.
Context budget: 300K, reason: 17 files, 15 checks, re-pins across 12 scripts.
Changes: a 401 no longer signs out: no Guest switch, no hidden songs, no band-data wipe; the sign-in screen opens (after any gig or live screen) and stays until sign-in or Sign out.

# session-end-keep-data: REPORT

Branch `cook/session-end-keep-data`, base `origin/mls-int-20261113` (merge-base 106e0cd). Nothing pushed, deployed, or run against Live or Cloudflare.
Ran in two sessions (the first ended at its context budget; HANDOFF-s0 in the first run folder). Laptop (Windows), headless Edge through `CHROME`.

## What changed

- **src/account.tsx**
  - `useAccount` now returns `ended` and `endSession`. `endSession` handles every 401: the account leaves the screen; the mark, backup state and band data stay; the `leadSheetsSessionEnded` key is set. A phone with no mark keeps nothing more: no key, no wipe.
  - `ended` holds only while both the key and a mark are present. A key with no mark is removed (`sessionEndedHere`).
  - `remember` (any account answer):
    - It always ends the session-ended state.
    - If the session had ended and the answer names another account, or the kept mark is `"1"`, it runs `clearPhone` and moves the backup to the new account.
    - `remember(null)` is unchanged: tapped Sign out, Delete account, or an answer naming no account clears the mark and the band data.
  - The launch and retry `/api/me` 401 now call `endSession` instead of `remember(null)`.
  - New `useOnline()` follows `navigator.onLine`.
  - `AccountSheet` gets `locked` and `onEnded`:
    - Its opening `/api/me` 401 calls `onEnded`.
    - In `run`, a signed-out refusal goes to `endedHere`: `onEnded`, back to Sign in, empty name boxes, no "You're signed out" line.
    - Sign out and Delete account pass `signedOutHere` and keep today's behaviour, including the error line.
    - When `locked`: no ✕, plus a Sign out button (`account-secondary`, 44 px) that calls `signedOutHere` with no server call.
- **src/backup.ts** `syncBackup`:
  - While the key is set it returns at once, signed out, with no request.
  - A 401 sets the key and keeps the backup state; `backupOff` is no longer called on a 401.
- **src/App.tsx**:
  - `me = ended ? null : owner` is used for signed-in requests: inbox, share follow, Bands tab, band page, plan gig, messages, room.
  - `useGigStage` gets the owner only while on a gig screen.
  - `forced = ended && online && !onStage && !liveRoute` opens the locked sheet; `onClose` is ignored while it is forced.
  - `runBackup`'s signed-out result and every `onSignedOut` prop call `endSession`. These are edited in place, so the file stays at 459 lines (merge-base 459) and its longest line is 368 characters on LF (≤ 372).
- **src/data-kinds.ts**: `SESSION_ENDED_KEY = "leadSheetsSessionEnded"` and its privacy row. The `leadSheetsSignedIn` row is reworded: tapped Sign out or Delete removes it, and a session that ends on its own keeps it.
- **scripts/check-session-end.ts** (new) and **package.json** (one line, `check:session-end`).
- Rule flips in 11 check scripts (below).

## Decisions

- **Shared key:** the session-ended key lives in src/data-kinds.ts, a pure module that backup.ts and account.tsx can both import. check-session-end writes the string out, so a renamed key fails the check by name rather than at import.
- **A 401 while already ended:** `endSession` only sets `ended` again and does not mark the account as decided, so a launch retry that later gets the account can still bring it back while the sheet is open.
- **Who closes the sheet after sign-in:** once the account is back, `forced` turns false and the sheet closes by itself. The same happens when a retry brings the account back while the sheet is open (the PR 262 stale-ui row).
- **What "online quiet" counts:** it counts from the moment the sheet shows. A GET /api/chat already sent by the same visibilitychange before the 401 came back is in flight, not a storm, so it is not counted.
- **A Delete answer lost, then a background 401:** the sheet stays on Delete account. Delete again goes through `deleteAccount` (today's path, `signedOutHere`) and still wipes.
- **Sign out button text:** the new button reads "Sign out" in plain JSX, as the sheet's two existing Sign out buttons do (account.tsx). That file's `MESSAGES` map holds refusal reasons only.

## Rule flips

Each one is limited to the assert that this change forces. Each named site was red on the fix before its flip, and green after it.

| Check | Lines | Was | Now |
|---|---|---|---|
| session-recover | :268 (app case "refused") | a launch 401: the mark leaves | the mark stays (SAM) |
| session-recover | :273 (wait) | the retry's 401 removing the mark | the retry's 401 setting `leadSheetsSessionEnded` |
| session-recover | :276 (forced by the flip) | GET /api/me count 2 | 3: launch, one retry, and the session-ended sheet's own GET /api/me |
| session-recover | :731 (fake-dom) | state SIGNED_OUT | `{state: OFFLINE_SAM, log: []}`: owner and mark stay, no wipe. :738 needed no change. |
| backup | :287 | BACKUP_KEY null after the 401 | BACKUP_KEY still names the account; every song and setting stays |
| session-probe | :627 | an ended session: account/owner/mark null, `clearPhone` | owner and mark stay SAM, no `clearPhone` |
| save-on-exit | helper lose401 249, 253 | waits for the mark to leave | waits for the session-ended key with the mark kept |
| save-on-exit | X13 :614, :623 | title "a 401 closes the question…"; expects no dialog | title "a 401 keeps the question and A's change…"; the question stays |
| save-on-exit | :803 | 401: mark null | 401: mark stays `"1"` and the session-ended key is set |
| save-on-exit | X19b-401 :833, :841 | title "…the change is the signed-out player's…" | title "…the change stays on the phone under the kept mark…"; the question API reads null after Don't save |
| save-model | :167 | the 401 reply clears mark and storedMark | the 401 reply keeps them |
| account-signout-handles | :240 (in 239-245) | the error line "You're signed out. Sign in again." | no error line (the brief: that line is not shown on this path) |
| setlist-code | :505 (one line added before it) | Sam's mark was still on the phone when only the cookie was cleared | `localStorage.removeItem("leadSheetsSignedIn")` first, so the visitor has no mark; case name and asserts unchanged |
| search | 356-368: title, :363 wait, :366 | "a signed-out phone shows no band songs…"; waits for the mark to leave; `[]` | "the same account keeps its band songs in search after the session ends"; waits for the key with the mark kept; `["The Blue Notes: Mustang Sally"]` |
| search | 400-419: title (369), :415 wait, :418 | "…drops the band songs…"; mark null; `[]` | "…keeps the same account's band songs…"; key set with the mark kept; `["The Blue Notes: Mustang Sally"]` |
| delete-account-wipe | "lost sync" :485 wait | BACKUP_KEY null | the session-ended key is set and BACKUP_KEY still names Hal (the mark). :494 and :495 unchanged and green. |
| unsaved-edit-guard | case "15.", the next = null pass: :545 wait, :548, :549 | waits for "couldn't keep a copy"; nothing stored; the old kept change unchanged | waits for the launch 401 to end the session; only Robin's key holds the change, and it holds the text typed after the 401. The other-account pass is unchanged. |
| unsaved-edit-guard | case "15.", the null pass: **:547 and :550** | "it still says so"; leaving asks first | null pass only: the editor never says it couldn't keep a copy, and leaving asks nothing |

**:547 and :550 go beyond the lines the brief names for case 15.** The brief lists only ":545 wait and :548-549". But the rule it orders ("after a launch 401 the change stays kept under the remembered account's key") makes :547 and :550 false in the same pass: a kept change does not say "couldn't keep", and leaving does not ask. Run flip-unsaved-2 shows :547 red after the named flips alone. Both are guarded by `next` so the other-account pass is unchanged. Case "16." was red only because case 15 threw before its own cleanup and left Robin's draft and the session-ended key on the phone (debug-unsaved-16). It is green with no change.

### Run-and-flip-only-if-red sites

- **No flip needed:** delete-account-wipe 459-462 and helper closeSheets 274-279, song-import 1760-1776, and chat 409-418 were all green.
- **settings-panel P23, :930 (inside 918-933): red, then flipped.** The case ended with `closeBy("Escape")`. After the 401 the locked session-ended sign-in sheet stays open in front of the panel, so Escape cannot close the panel (final-settings-panel log, line 27). The line now waits for that sheet with no ✕ in front of the panel. The case's other asserts are unchanged, including :926 (the panel shows Sign in). After the flip: exit 0 (flip-settings-panel).

### REPIN-NEEDED (resolved: CoS approved the :515 re-pin; done in c9b9bc9)

`REPIN-NEEDED check:save-model:515 leaveAsAnswered's want is null for a foreground 401 (the replay's copy of the :167 model rule); the session-end rule keeps the mark, so the replay stops at :516 "the 401 answer had not reached useAccount before the leave (mark 1)". The brief names only :167 in check:save-model.`

- **Evidence that this is the only red in check:save-model:** with only :515 changed to `const want = reply === "A" ? ACCOUNT : before;`, in a scratch tree at cec0797 and never committed, the check exits 0: "12031 states, 57579 transitions … replayed in 140.3s" (scratch-save-model-515). The first session saw the same thing (save-model-scratch515 in its run folder).
- **Left as is:** per the brief, :515 is not re-pinned, and check:save-model stays red on this branch (final-save-model, exit 1).
- **Decision for Terry:** allow the :515 re-pin, which is the one-line change above.

### Not caused by this change: song-import `perf 2`

check:song-import fails only `perf 2` (100 picked text files within 5 s at 4× CPU slowdown): 11875 ms on the branch. The base 106e0cd fails the same case on this laptop, at 16870 ms (base-song-import). It is a timing case outside the 1760-1776 site, so nothing was changed. One rerun on the branch, per CLAUDE.md rule 5: the same case fails at 13761 ms (rerun-song-import). On Linux CI it should be judged by Deep verify.

## Corrective retry 2: Deep verify at c9b9bc9 (run 49739973239)

Deep verify failed on check:teach, check:chordpro-phone and check:password. The shard logs came from the run's `logs-shard-3/4/5` artifacts. Logs below are in L2 = `C:\Users\guard\cooks\runs\My-Lead-Sheet_session-end-keep-data_20261216-022513\tool-logs\`.

- **check:teach: a real regression, fixed.** All 9 cases failed with an empty app: "no "Scroll settings" button in: ". `useOnline` (new in src/account.tsx) runs on every App mount. It subscribed with a bare `addEventListener` and read `navigator.onLine`. check:teach mounts the App on fake-dom, where only `window` carries `addEventListener` and Node's navigator has no `onLine`. The subscribe threw, and React unmounted the whole tree. The `addEventListener` calls that were already in `useAccount` only run after a failed launch or a Preview retry, so check:teach never reached them.
  - Reproduced first: the new check:session-end case **"bare host"** mounts the App the way check:teach does. Committed alone (58561ae). Red on c9b9bc9: "FAIL bare host: the app shows nothing on #/songs" (L2\20261216-022955-5491-session-end-bare-head2.log, exit=1). check:teach was red the same way locally (L2\20261216-022616-5323-teach-head.log, exit=1).
  - Fix (edc171c): `useOnline` now listens through `window.addEventListener` and treats a missing `onLine` as a signal (`typeof navigator === "undefined" || navigator.onLine !== false`, as in src/saved-links.ts). Browsers behave the same as before. After the fix: "bare host" ok (L2\20261216-023011-5520-session-end-bare-fix.log) and check:teach "teach ok" (L2\20261216-023013-5542-teach-fix.log).
- **check:chordpro-phone P11: a timing race in the check and band-page, not caused by this branch.** CI said "P11 … a Songs button to tap". P11 waits for `.band-page` `data-view === "band"` and then taps the Songs tab once. But src/band-page.tsx:625-626 renders the loading state (`!band && !cached`) with `data-view="band"` too, so when `POST /api/bands/open` is slow the wait passes before the tabs exist. This branch changes neither band-page.tsx, scripts/check-chordpro-phone.ts nor scripts/app-page.ts (`git diff origin/mls-int-20261113...HEAD` on them is empty).
  - Reproduced: with a 2.5 s delay added to `/api/bands/open` in the check's own fetch spy (a temporary edit, reverted and never committed), P11 fails with the CI message (L2\20261216-023249-5722-chordpro-phone-DEMO-slow-band.log, exit=1). Unchanged, it passes on the head twice (L2\20261216-022646-5367-chordpro-phone-head.log, exit=0, plus the second unpatched run before the demo).
  - Not fixed here: the fix is a wait for `.band-tabs` in check-chordpro-phone.ts. That file is not owned by this brief, and the retry rule says not to edit tests written earlier. It is listed for a later cook.
- **check:password: a flake under load (CLAUDE.md lists it as known flaky).** CI: "Kim's password is waiting" got 401, want 429 (:145, a Worker-only API case). This branch changes no `worker/` file and nothing on the password path. One rerun on the head, per rule 5: exit 0 (L2\20261216-023038-5577-password-head.log). Deep verify's history shows the same pattern on other branches: a check fails once and passes at the same SHA (mirror, song-paste, sync-rating, guest, library-consistency).

## For a later cook (not changed here)

- **check:chordpro-phone P11 race:** wait for `.band-tabs` (or for the band to load) before tapping Songs. src/band-page.tsx:625-626 gives the loading state `data-view="band"`, so the current wait can pass too early on a slow runner.

- **Per-screen 401 words in files this brief does not own:** src/send-song, song-notes, shared-by-me, library-lists holds, band-library, gig-setlist-pick, sync-bandmate, share-sync. These still show their own signed-out words. Any `onSignedOut` they call now reaches `endSession` through App.tsx.
- **Stale test titles outside the flip lines:**
  - check:session-recover `NAMES.refused` (line 78) still describes the old rule.
  - check:unsaved-edit-guard case "15." title (line 51) still says the signed-out player's change is never stored.
- **Guards that pass on the old code, and the mutant that turns each red:**
  - "other account": drop `clearPhone()` in `remember`'s `kept !== null && kept !== next.userId` branch. It goes red with "Sam's band copies are cleared: got {songs:1,packs:1,owner:u-sam}".
  - "sign out unchanged": drop `if (!next) clearPhone()` in `remember`. It goes red with "tapped Sign out: band data cleared", and "screens" goes red too.

## Notes

- The brief's first step, loading the `pstack:poteto-mode` skill, could not be done in either session. The Skill tool refused it as user-invoke-only (disable-model-invocation).
- No lint script in package.json.
- Windows: the working tree uses CRLF (autocrlf); the committed blobs are LF. App.tsx was measured on the committed blob.

## Questions

No product question. The one open item is the save-model :515 re-pin above. Following the brief's rule, the job stops there.

## Briefed checks at the retry-2 head (src edc171c; logs in L2)

| Check | Exit | Log (L2 unless named) |
|---|---|---|
| build | 0 | 20261216-023418-5809-r2-build |
| check:session-end | 0 (11 of 11, incl. "bare host"), 3 runs | 20261216-023432-5848-, -023547-5908-, -023703-5968-r2-session-end |
| check:account | 0 | 20261216-023821-6060-r2-account |
| check:backup | 0 | 20261216-023832-6094-r2-backup |
| check:session-probe | 0 | 20261216-023852-6132-r2-session-probe |
| check:session-recover | 0 | 20261216-023953-6186-r2-session-recover |
| check:save-on-exit | 0 | 20261216-024045-6236-r2-save-on-exit |
| check:account-signout-handles | 0 | 20261216-024448-6363-r2-account-signout-handles |
| check:save-model | 0 (:515 re-pinned in c9b9bc9, CoS-approved) | 20261216-024538-6413-r2-save-model |
| check:privacy | 0 | 20261216-024803-6501-r2-privacy |
| check:metronome-start | 0 | 20261216-024818-6537-r2-metronome-start |
| check:delete-account-wipe | 0 | 20261216-025124-6637-r2-delete-account-wipe |
| check:song-import | **1** on this laptop: `perf 2` only (11828 ms vs 5 s at 4× CPU slowdown). Base 106e0cd fails it here too (16870 ms). On Linux Deep verify at c9b9bc9: **0** (shard 2, 33 s) | 20261216-025403-6671-r2-song-import; idle rerun 20261216-030442-6899-r2-song-import-idle (exit 1, `perf 2` 12152 ms); L\20261216-012612-5028-base-song-import; CI run 49739973239 |
| check:settings-panel | 0 | 20261216-025516-6706-r2-settings-panel |
| check:chat | 0 | 20261216-025723-6748-r2-chat |
| check:search | 0 | 20261216-025807-6778-r2-search |
| check:setlist-code | 0 | 20261216-025839-6808-r2-setlist-code |
| check:unsaved-edit-guard | 0 | 20261216-025927-6838-r2-unsaved-edit-guard |
| check:teach (retry 2) | 0 | 20261216-023818-6028-r2-teach |
| check:chordpro-phone (retry 2) | 0 (P11 race explained above) | 20261216-022646-5367-chordpro-phone-head |
| check:password (retry 2) | 0 (one rerun) | 20261216-023038-5577-password-head |

No lint script in package.json. Earlier runs (src efec4e8) are in `…_20261216-005123\tool-logs` and `…_20261215-211229\tool-logs`.

## Fix round: PR #264 laptop check at 6ccd6da

L3 = `C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-session-end-keep-data-fix_20261216-041028\tool-logs\`.

- [x] P2 CLASS=state-machine: offline after a session end, Bands and the band page say "Sign in to see your bands" although the band copies are kept.
  FIXED in 9ac45c2, proved by check:session-end "offline relaunch".
  - Case first. "offline relaunch" now opens `#/band/b-seeds` and `#/bands` with no signal after the 401. It wants "The Seeds" and "Open Friday" on the band page, and on Bands the can't-reach words with no "Sign in to see your bands". It then brings the signal back on `#/bands` and wants no `/api/bands*` request to reach the server. On the 6ccd6da src it failed: the band page showed "Sign in to see your bands." (L3\20261216-041417-7175-session-end-offline-before.log, exit=1).
  - Fix. `src/App.tsx` adds `kept = ended && !signal` to the line that already derives `me`. With `kept`, `BandPage` gets `owner`, so its reads fail with no signal and it shows the band copies from the phone, as in the reviewer's control run B. Once the signal is back, `kept` is false and the page gets `me` (null) behind the sign-in screen, as before. `BandsTab` keeps `me` (null while ended) and gets `kept`. With `kept` it shows the same "Can't reach the server" words as with no signal and no 401, and it sends nothing. The tab keeps no band list on the phone, so control run B shows no list either. That change adds `src/bands.tsx` to this PR's files (the `kept` prop and its 7-line branch).
  - Why Bands does not get the account too. That was tried first. The band page passed, but the tab's own `online` refresh ran before App re-rendered and sent one `/api/bands` that got a 401 (L3\20261216-041529-7240-session-end-offline-after.log, exit=1, "got 5, want 4").
  - After. The case passes (L3\20261216-041740-7389-session-end-offline-after3.log, exit=0). The full check:session-end and `npm run build` results are in EVIDENCE. `src/App.tsx` stays at 459 lines with its longest line at 368, the same as 6ccd6da, so the App.tsx line guards (metronome-start G1, save-on-exit G3, edit-cleanup R3) see no change. Those guards were not run (fix-round rule: only the named checks).
  - Make it impossible: level 4 (a check). The new asserts in "offline relaunch" fail at 6ccd6da and pass at the fix (FIX-PROOF.txt top lines). Level 1 does not fit in this round. A band screen that reads the phone and also asks the server takes one `me` string, so it cannot tell "read the phone" apart from "ask the server". Splitting that `me` touches band-page.tsx and its children, which this PR does not own.
  - Not changed (later cook): offline with no 401, the Bands tab also lists no band, because it keeps no list on the phone. A player reaches a band page offline only from a link or history. That is the same with and without the 401.

## Deep fix round: PR #264 re-check at 7c1c492

L4 = `C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-session-end-keep-data-fix-deep_20261216-044718\tool-logs\`. No product code changed in this round (`git diff 7c1c492 HEAD -- src` is empty). The src at 7c1c492 already gives up the kept account once the signal is back. The gap was in the check, which never looked at the band page after the signal came back. Because the product is correct, every red run below is on a temporary mutant in src/App.tsx, restored with `git checkout`. An "exit 1 at the failed head" proof cannot hold for this round.

- [x] P2 state-machine (offline after a 401, Bands and the band page said "Sign in to see your bands"): FIXED.
  Still FIXED in 9ac45c2. At 49dd3aa, "offline relaunch" keeps both offline asserts: the band page shows The Seeds and Open Friday, and Bands shows the can't-reach words, not Sign in. The case passes 3 of 3 (L4\20261216-045550-8301-session-end-offline-v2-head.log, L4\20261216-050030-8474-session-end-offline-v2-head-2.log, L4\20261216-050051-8503-session-end-offline-v2-head-3.log, each exit=0).
- [x] P2 CLASS=state-machine: no check covers the band page giving up the kept account when the signal comes back.
  FIXED in 49dd3aa, proved by check:session-end "offline relaunch".
  - Gap reproduced. 7c1c492's case on the reviewer's mutant `bandMe = ended ? (owner ?? null) : me`: exit=0, "1 of 1 cases ok" (L4\20261216-044949-8076-session-end-offline-MUTANT-oldcheck.log).
  - First try, 53943e5, moved the signal-back step from `#/bands` onto `#/band/b-seeds`. That caught the bandMe mutant but dropped the Bands pass. The Bands pass is what caught the BandsTab `online`-refresh race in the last fix round. Measured: the mutant `<BandsTab me={bandMe}` (src/App.tsx:402) passes the 53943e5 check (L4\20261216-045436-8227-session-end-offline-MUTANT-bandstab-on-fb0e67b.log, exit=0) and fails the 7c1c492 check with "got 3, want 2" (L4\20261216-045504-8262-session-end-offline-MUTANT-bandstab-on-7c1c492check.log, exit=1).
  - 49dd3aa restores the Bands pass and adds a band-page pass. With no signal after the 401: (1) the band page shows The Seeds and Open Friday; (2) `#/bands` shows the can't-reach words. (3) The signal comes back on `#/bands`. The sheet opens with no ✕, and no band request reaches the server. (4) The signal drops and the app relaunches with no sheet. (5) The band page again shows the kept band offline. (6) The signal comes back on the band page. The page behind the sheet says "Sign in to see your bands" with no Open Friday, and no band request reaches the server. The no-✕ assert runs only in pass (3).
  - Red on 49dd3aa, both mutants. bandMe ignores the signal: exit=1, "FAIL offline relaunch: signal back: the band page behind the sheet asks for sign-in, not the ended account's band" (L4\20261216-045608-8332-session-end-offline-v2-MUTANT-bandme-ignores-signal.log). BandsTab gets bandMe: exit=1, "FAIL offline relaunch: signal back on Bands: no band request reached the server while the session was over: got 3, want 2" (L4\20261216-045623-8366-session-end-offline-v2-MUTANT-bandstab-gets-bandme.log).
  - Green on the 49dd3aa tree. The case passes 3 of 3 (logs in the item above). The whole check:session-end exits 0 with "11 of 11 cases ok" (L4\20261216-045642-8400-session-end-v2-full-head.log).
- [x] P2 CLASS=paperwork: the fix round added no EDGE-CASES row.
  FIXED. EC-242 is in `reports/session-end-keep-data/EDGE-CASES-row.md` (fb0e67b, updated in this commit) and is line 200 of `C:\Users\guard\cooks\EDGE-CASES.md`. The row names the class from the CoS note: a screen that reads the phone and also asks the server takes one `me`, so a session end hides kept data. The account a screen gets must follow both "session ended" and "signal", and each transition needs an assert. Its "Test that must exist" cell names both signal-back passes.
  - `cooks\EDGE-CASES.md` is outside this run's listed write paths. It was written because the brief names it, and the path-jail hook did not block it. The first session gave line 200 a CRLF ending, while lines 1-199 end in LF. This session rewrote only line 200, with LF. A byte compare shows lines 1-199 match a backup taken in the temp folder first. The BOM is intact, the file has 200 lines, and it holds no CR.
- Checks run: only check:session-end (named by the findings; its script is the only code file changed). No src file changed, so no other check covers a changed file and the earlier checks stay as they were. `npm run build` not rerun: no src change since L3's build-final.

## EVIDENCE

L2 = `C:\Users\guard\cooks\runs\My-Lead-Sheet_session-end-keep-data_20261216-022513\tool-logs\` (retry 2: every check:session-end row also passed 3 times there with 11 of 11 cases, r2-session-end logs). Log folder L = `C:\Users\guard\cooks\runs\My-Lead-Sheet_session-end-keep-data_20261216-005123\tool-logs\`. Each check:session-end row passed in all 3 green runs on the final head: L\20261216-013021-5101-green-session-end-1.log, L\20261216-013145-5131-green-session-end-2.log, L\20261216-013301-5161-green-session-end-3.log. It was red by name on the old src: L\20261216-010341-3980-session-end-RED-old-final.log (8 FAIL; the guards pass, and each guard's mutant is under "For a later cook").

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| 401 keeps data, opens sign-in | check:session-end "backup 401" (360 px touch, 1280 px mouse: no ✕; Escape and a backdrop tap leave it open) | PASS | L\20261216-013021-5101-green-session-end-1.log |
| offline after 401 | check:session-end "offline relaunch" | PASS | L\20261216-013021-5101-green-session-end-1.log |
| sync after same-account sign-in | check:session-end "same account" | PASS | L\20261216-013021-5101-green-session-end-1.log |
| other account | check:session-end "other account" (also: a launch 200 over a "1" mark with no session-ended key keeps band data); guard, killed by mutant | PASS | L\20261216-013021-5101-green-session-end-1.log; L\20261216-005823-3725-mutant-other-account.log |
| every 401 path the same (launch, retry, chat, band, the open sheet's own GET /api/me, Change password) | check:session-end "every 401" | PASS | L\20261216-013021-5101-green-session-end-1.log |
| gig screen waits | check:session-end "gig waits" | PASS | L\20261216-013021-5101-green-session-end-1.log |
| signal lost while the sheet is open; key with no mark | check:session-end "signal drops" | PASS | L\20261216-013021-5101-green-session-end-1.log |
| Sign out and Delete account unchanged | check:session-end "sign out unchanged" (incl. Delete again after a lost answer and a background 401); guard, killed by mutant | PASS | L\20261216-013021-5101-green-session-end-1.log; L\20261216-010008-3790-mutant-sign-out.log |
| online after 401: no request storm | check:session-end "online quiet" | PASS | L\20261216-013021-5101-green-session-end-1.log |
| sign-in screen 360/390/768/1024/1280 px light and dark, Sign out reachable, 44 px | check:session-end "screens"; shots in reports/session-end-keep-data/shots | PASS | L\20261216-013021-5101-green-session-end-1.log |
| briefed checks green | 17 of 18 exit 0 at the retry-2 head (table above). check:song-import exits 1 on this laptop on `perf 2` only. It is red at base too, and exits 0 on Linux Deep verify at c9b9bc9. | PASS on CI; laptop `perf 2` timing only | L2\20261216-025403-6671-r2-song-import.log; CI run 49739973239 |
| Deep verify retry 2 (teach, chordpro-phone, password) | teach: "bare host" red then green, check:teach 0. chordpro-phone: P11 race reproduced with a slow band load, 0 on head. password: 0 on rerun | PASS | L2\20261216-022955-5491-session-end-bare-head2.log; L2\20261216-023011-5520-session-end-bare-fix.log; L2\20261216-023818-6028-r2-teach.log; L2\20261216-023249-5722-chordpro-phone-DEMO-slow-band.log; L2\20261216-023038-5577-password-head.log |
| Fix round P2: offline after a 401, the band page shows the kept band and Bands asks nothing | check:session-end "offline relaunch": red on 6ccd6da src, green after | PASS | L3\20261216-041417-7175-session-end-offline-before.log (exit=1); L3\20261216-041740-7389-session-end-offline-after3.log (exit=0) |
| Fix round: build and the whole check:session-end on the final tree | `npm run build` exit=0; check:session-end "11 of 11 cases ok" exit=0 | PASS | L3\20261216-041956-7499-build-final.log; L3\20261216-042021-7527-session-end-full-final.log |
| Deep fix: signal back on Bands sends nothing, and signal back on the band page gives up the kept account | check:session-end "offline relaunch" at 49dd3aa: red on mutant `bandMe = ended ? …` and on mutant `<BandsTab me={bandMe}` (old case green on the first; 53943e5 check green on the second); green 3 of 3 on 7c1c492 src; whole check 11 of 11 | PASS | L4\20261216-045608-8332-session-end-offline-v2-MUTANT-bandme-ignores-signal.log (exit=1); L4\20261216-045623-8366-session-end-offline-v2-MUTANT-bandstab-gets-bandme.log (exit=1); L4\20261216-044949-8076-session-end-offline-MUTANT-oldcheck.log (exit=0); L4\20261216-045436-8227-session-end-offline-MUTANT-bandstab-on-fb0e67b.log (exit=0); L4\20261216-045550-8301-session-end-offline-v2-head.log, L4\20261216-050030-8474-session-end-offline-v2-head-2.log, L4\20261216-050051-8503-session-end-offline-v2-head-3.log (exit=0); L4\20261216-045642-8400-session-end-v2-full-head.log (exit=0) |
