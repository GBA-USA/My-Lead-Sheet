## HANDOFF
GOAL: A person with no account opens a guest invite, taps Join, and is on the gig with no sign-in screen at any step; they see only that gig and what its pass opens, with or without a signal, until the pass ends.
DECIDED: Opus high (src/App.tsx and the sign-in path). New `src/guest-phone.ts` owns one new localStorage key, `leadSheetsGuest`: the guest id, the `claimKey`, and for each pass the band id, gig id, band and gig names, when it was accepted, when it ends and which reminders were dismissed (the last field is written by cook signin-guest-reminders; define it here as empty). For a `guest` code the invite effect in `App` opens `GuestPassSheet` directly and never calls `setAccountOpen(true)`; the `guest` entry leaves `LINES` in `src/pending-invite.ts`; `GuestPassSheet` is drawn with or without an account. Join makes a `claimKey` (22 base64url characters from `crypto.getRandomValues`), stores it before the request, sends `{ code, claimKey }` to `POST /api/guest/claim`, stores the pass from the answer and opens the gig. A retry after no answer sends the same key. "Me" on the gig screens is `owner`, or the guest id when there is no account, so `useGigStage`, `GigViewScreen` and `GuestRooms` are passed that id and are otherwise unchanged; the phone's band data belongs to it (`leadSheetsPhoneOwner`). A phone with a live pass and no account shows the guest home, new `src/guest-home.tsx`: each gig it holds a pass for with its dated end (`endLine`), Open gig, and a Create account button; no tabs, no My Songs, no built-in songs, no Bands, no Messages. `#/songs`, `#/setlists`, `#/bands` and `#/messages` on such a phone show the guest home. A `401` on a guest route reads as the pass being over (the existing `pass-ended` words). Create account opens the normal sign-in screen, which closes back to the guest home. When a pass ends its record leaves the key and its pack leaves the phone (`dropEndedPacks`, `atPassEnd`). A signed-in account that opens a guest invite claims it with its account, as today.
REJECTED: any sign-in or sign-up step before Join; a name field for the guest; showing My Songs, built-in songs or any band screen to a guest; keeping the guest id as proof of identity (the cookie is the proof; the id on the phone only labels data).
Ruled out: the Worker (cooks signin-guest-identity and signin-guest-week, merged before this); reminders and the after-7-days screen (cook signin-guest-reminders); moving a pass to a new account (cook signin-guest-keep); the wall for phones with no pass (cook signin-wall); `src/account.tsx`.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md section 4.4; Terry decision 3, Dec 15 2026; re-read `App` (the invite effect, the `landings` map, the `guestPass` render line), `useInvite` and `GuestPassSheet` at your start head.
NEEDS TERRY: none to start. Plan section 9 Q3 (a guest who changes phone or adds the app to the Home Screen after accepting) follows today's rule here: the pass is taken, ask the band for a new one.
Context budget: 300K, reason: 12 files, App.tsx net-zero, 9 checks.
Changes: a guest invite no longer opens the sign-in screen; `GuestPassSheet` shows with no account; new screen guest home; new key `leadSheetsGuest`; the words "Sign in or create an account to join the gig as a guest." are removed.

---

# signin-guest-phone report

Built as `cook/signin-guest-phone` off `origin/mls-int-20261113` at base 4c2e2f3 (signin-guest-identity, signin-guest-week and session-end-keep-data merged). Brief: `docs/cooks/signin-guest-phone.md` at 7a6ffe6. Linux cloud session, run by ClaudeDuet's own Switchboard routine. Nothing was merged or deployed. Wrangler ran only in local mode, through the checks. Live, main, mls-int, Brian's repo and Cloudflare Access were not touched.

`/pstack:poteto-mode` (the brief's first line) is not available in this session, so I worked the brief without it. `context/INDEX.md` is on the laptop and not in this container. I worked from the brief and the files it names, re-read at 4c2e2f3. There is no `q` wrapper in this container. Every named check ran through `npm run <check>` with the sandbox proxy variables unset for that one process, as in signin-guest-week. With the proxy set, the browser cases of check:guest fail on the base as well.

## Delivery

This session may push only to its own branch, `claude/sharp-carson-589df4`, so the work is there: 4 commits on 4c2e2f3 (the check, the product code with the flips, the one-copy and privacy fixes, then this report). The local branch was `cook/signin-guest-phone`. As with signin-guest-identity, CoS can push it on as `cook/signin-guest-phone` (`git push origin origin/claude/sharp-carson-589df4:refs/heads/cook/signin-guest-phone`) and open the draft PR into `mls-int-20261113`. I opened no PR.

## What changed

| File | Change |
|---|---|
| src/guest-phone.ts (new) | Owns `leadSheetsGuest`: `{ guestId, claimKey, passes: [{ bandId, gigId, bandName, gigName, acceptedAt, expiresAt, dismissed: [] }] }`. `guestPhone()` makes the record (and the 22-character `claimKey`) before any request carries it. `keepPass`, `dropPasses`/`dropPass` (record and pack together), `isGuestId`, `passOver` (words for this launch), and `useGuestPhone(active)`, which returns `me` (the guest id while a pass lives or a pass just ended), the live passes and the over words. At each pass's end (`atPassEnd`) it drops the record and the pack and says "This pass has ended". On read it also sweeps records that ended while the app was closed. |
| src/guest-home.tsx (new) | The guest home: "Guest pass". Each gig with its band, `endLine` and Open gig, then Create account. No tabs, My Songs, built-in songs, Bands or Messages. With a signal it asks `gig/open` once per pass. `pass-revoked`/`pass-ended`/`code-stopped`/`code-ended`/`guest`, or a 401 (read as `pass-ended`), drops that pass and shows the pass sheet's words. |
| src/App.tsx | Net-zero lines (459 → 459), longest line 368 (unchanged). Line 14 adds the two imports. Line 95: `guest = useGuestPhone(owner === null)`, `gigMe = owner ?? guest.me`. Line 149: on a guest phone every address but `gig` parses as `missing`, so the tabs go and line 399 draws `GuestHome` there instead of `MissingPage`. Invite effect (164): a `guest` code with no account no longer calls `setAccountOpen(true)`; it lands like any other code. Line 172: `useGigStage` gets `gigMe` on the stage. Line 383: `GuestPassSheet` is drawn with or without an account (`guest={!account}`). Line 424: `GigViewScreen me={gigMe}`. |
| src/guest-pass.tsx | `GuestPassSheet` takes `guest`. Join with no account sends `{ code, claimKey }` (the key kept on the phone), stores the pass from the answer (`keepPass`) and opens the gig. Join waits 8 s at most (`within`), then shows the offline words, and a retry sends the same key. A 401 calls `onSignedOut` only for an account. |
| src/pending-invite.ts | The `guest` entry leaves `LINES`. The words "Sign in or create an account to join the gig as a guest." are gone. |
| src/gig-view.tsx | On a guest phone (`isGuestId(me)`), a 401 reads as `pass-ended`. A pass the server calls over also drops its record (`dropPass`) and keeps the words (`passOver`), and the pass-over screen offers Create account (`onSignIn`). Otherwise unchanged. |
| src/account.css | `.guest-home` rules beside the sheet rules: theme tokens only, one line per row (`nowrap` + ellipsis), Open gig as a 44 px `account-primary`. |
| src/data-kinds.ts | New `leadSheetsGuest` entry. `leadSheetsPendingInvite` and `leadSheetsPhoneOwner` reworded for guests. |
| scripts/check-guest-no-account.ts (new), package.json (one line) | 7 cases named by the evidence rows. |
| scripts/check-guest.ts | The three Rule flips below. |

`src/main.tsx` is unchanged. `dropEndedPacks` already runs before the first render, and `useGuestPhone` sweeps ended records on its first read, before the guest home draws. No new library.

**The guest id on the phone.** The Worker strips `holder` from the claim answer and the `mls_guest` cookie is HttpOnly, so the phone cannot learn the server's guest id, and the Worker is out of scope. The phone draws its own `guest_` + 22-character label, as the brief's REJECTED line allows ("the id on the phone only labels data"). It labels `leadSheetsPhoneOwner` and is what `useGigStage`, `GigViewScreen` and `GuestRooms` get as `me`. The cookie stays the only proof. Effect: the live gig socket and roster run under the server's guest id while the phone's `me` is its own label. A guest never leads, is never on the lineup and sees no member list, so nothing compares the two today. A later cook that shows a guest their own roster row would need the Worker to return the id.

## Rule flips

| Site (at 4c2e2f3) | Was | Now | Why |
|---|---|---|---|
| scripts/check-guest.ts:565-585 | "opening a pass with no account leads to sign-up then the gig card, and there is no name-only path": the sign-in sheet says "as a guest", Create account, then Join; the pass is bound to the new account | "opening a pass with no account shows the pass sheet and Join, with no sign-in screen and no name field": the pass sheet shows and the sign-in sheet never does. The no-name-field assert (was :571) is kept. Join opens the gig card, and the pass is held by a `guest_` id | the brief's flip: no sign-in step before Join |
| scripts/check-guest.ts:586-603 | name kept. `atStep("start")` and ✕ on the sign-in sheet | the same name. It waits for the pass sheet and taps its ✕. The reload assert also covers the pass sheet | the brief's flip: the sheet a link opens is the pass sheet |
| scripts/check-guest.ts:604-617 | "a pass ended while the visitor signs up says so kindly" | "a pass that ended before Join says so kindly": revoked while the pass sheet is open, then Join, and the band-ended words show with no gig | the brief's flip |

The cookie seed (`signedInAs`, `Network.setCookie`) stays for the account cases. Run and green as written, with no flip needed: check-guest.ts "a guest pass scanned in the app's Bands scanner opens the guest sheet" and "a band member who opens a guest pass link is told they're in the band"; check:ux-invite-links (all green, the 314-317 case included); check:links ("Sign in to join the gig" stays). `atStep` in check-guest.ts is now unused. I left it, since the flips change only the asserts they force. No `REPIN-NEEDED`.

## Red first, then green

- Commit 60e3df9 (the check and the package.json line, no product code) on 4c2e2f3. The first version of the check, run before any product code was written: 7 of 7 cases FAIL by name (`logs/red-on-base-first.log`). The check was then tightened (theme switch, trailing-slash assert, stub clean-up) in 8aa7196.
- The final check file, copied onto a clean 4c2e2f3 worktree: 7 of 7 FAIL by name again (`logs/red-on-base.log`).
- HEAD 409c8cb: green 3 runs (`logs/guest-no-account-run1..3.log`).

## Bite proof

`reports/signin-guest-phone/mutate.py` applies each mutation to HEAD, runs check:guest-no-account once and restores the file. Logs are in `logs/mutations/`.

| Mutation | Turns red |
|---|---|
| M1 restore the `!account` branch for guest codes (the sign-in screen opens first) | all 7 (join with no account, no signal, join retried, nothing else, pass over, shared phone, screens) |
| M2 the gig stage keeps no guest id (`owner ?? null`) | no signal, pass over, shared phone |
| M3 a new claim key on every Join | join retried |
| M4 the four tab addresses keep their screens on a guest phone | no signal, nothing else, pass over, shared phone, screens |
| M5 a pass that is over keeps its record on the phone | pass over |
| M6 the guest home shows over an account (`useGuestPhone(true)`) | shared phone |
| M7 Open gig loses its 44 px button class | screens |

On the first try M5 removed only the end timer's `dropPasses` and the case stayed green: the render-time sweep in `useGuestPhone` drops the record too. M5 now removes the record write in `dropPasses`, the one place a record leaves, and the case goes red.

## Also run

| Check | Result | Log |
|---|---|---|
| build | exit 0 | logs/build.log |
| check:guest | 33 ok, exit 0, with the three flips (the base: 33 ok, `logs/also/guest-on-base.log`) | logs/also/guest.log |
| check:guest-identity | 15 ok, exit 0 | logs/also/guest-identity.log |
| check:ux-invite-links | exit 0 | logs/also/ux-invite-links.log |
| check:links | exit 0 | logs/also/links.log |
| check:ux-gig-view | exit 0 | logs/also/ux-gig-view.log |
| check:privacy | exit 0 after one fix of mine: the first wording of `leadSheetsGuest` had an apostrophe, and the privacy page escapes it | logs/also/privacy.log |
| check:metronome-start | exit 0, G1: App.tsx 459 lines = the base | logs/also/metronome-start.log |
| check:one-copy | exit 0 after one fix of mine: its import scan reads the first import on a line only, so `./guest-home` leads App.tsx line 14 | logs/also/one-copy.log |

## Required cases: how each is covered

- **No account, online:** "join with no account". `.account-sheet[data-step]` (the sign-in sheet) and the old sign-in line are asserted absent after every step, and a MutationObserver from the first frame proves they never appeared. The pass sheet keeps its `account-sheet` look class, so the check reads the sign-in sheet by `data-step`, as `scripts/app-page.ts` does.
- **Scanner path / link while another sheet is open:** the in-app scanner lives in the Bands sheet, which `App` draws only for a phone with an owner. A phone with no account cannot reach it, so it has no scanner path to cover. The account scanner path stays covered and green in check:guest. The link opened over another sheet is covered: the visitor opens the sign-in sheet from Settings, then the link. The pass sheet shows and Join works with no sign-in step.
- **Input variants:** `?from=text` and a link opened twice work. The second Join on a phone that holds the pass is not told `pass-claimed`. A trailing slash is not a code link to the Worker (`worker/codes.ts` `LANDING_PATH = /^\/c\/([^/]+)$/`), so it never reaches the app. The Worker answers it with its JSON 404 (not blank, nothing of the gig). That page is the Worker's, which is out of scope: see the follow-ups.
- **No signal, join retried, nothing else, pass over (view open, app closed, revoked while away), shared phone, screens:** the cases of the same names.
- **Screens:** 360/390/768/1024/1280 px in the Day theme (light) and the Stage theme (dark). The app's light and dark are its Settings themes (`src/storage.ts` `THEMES`), not `prefers-color-scheme`. Every button and link in the guest home and the pass sheet is at least 44 by 44 px. Each guest home row is one line at 360 px. No horizontal scroll. No `background-image` or `backdrop-filter`. The body background differs between the themes.

## Not in this cook (follow-ups)

- The admin's pass form still says "A guest needs an account, made in one or two taps. The pass works for the first account that opens it." (`src/guest-pass.tsx` PassForm). That is no longer true. The brief's Changes line does not list these words, so I left them for CoS to reword.
- A guest link with a trailing slash gets the Worker's bare JSON `404` rather than its short refusal page, because `LANDING_PATH` does not take the slash (Worker, out of scope).
- The phone's guest id is its own label, not the server's (see "The guest id on the phone"). If a later screen must match the server's guest id, the claim answer has to carry it.
- Reminders and the after-7-days screen (signin-guest-reminders), moving a pass to a new account (signin-guest-keep) and the wall for phones with no pass (signin-wall) are untouched. `dismissed` is defined as `[]`.

## Evidence

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| a guest joins with no sign-in screen | check:guest-no-account "join with no account" | PASS (3 runs; red on 4c2e2f3; M1 bites) | reports/signin-guest-phone/logs/guest-no-account-run1..3.log |
| offline open from the phone | check:guest-no-account "no signal" | PASS (3 runs; red on base; M2, M4 bite) | reports/signin-guest-phone/logs/guest-no-account-run1..3.log |
| a lost answer does not strand the guest | check:guest-no-account "join retried" | PASS (3 runs; red on base; M3 bites) | reports/signin-guest-phone/logs/guest-no-account-run1..3.log |
| a guest sees only the gig | check:guest-no-account "nothing else" (four routes) | PASS (3 runs; red on base; M4 bites) | reports/signin-guest-phone/logs/guest-no-account-run1..3.log |
| end and revoke clear the phone | check:guest-no-account "pass over" | PASS (3 runs; red on base; M5 bites) | reports/signin-guest-phone/logs/guest-no-account-run1..3.log |
| guest and account on one phone do not leak | check:guest-no-account "shared phone" | PASS (3 runs; red on base; M6 bites) | reports/signin-guest-phone/logs/guest-no-account-run1..3.log |
| screens fit, 44 px, light and dark | check:guest-no-account "screens" | PASS (3 runs; red on base; M7 bites) | reports/signin-guest-phone/logs/guest-no-account-run1..3.log |
| new key on the privacy page | check:privacy | PASS | reports/signin-guest-phone/logs/also/privacy.log |
| App.tsx net-zero | check:metronome-start G1 | PASS (459 = 459; longest line 368) | reports/signin-guest-phone/logs/also/metronome-start.log |
