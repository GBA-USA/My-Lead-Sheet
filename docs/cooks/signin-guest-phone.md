/pstack:poteto-mode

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

## Owned files
src/App.tsx, src/guest-pass.tsx, src/pending-invite.ts, new src/guest-phone.ts, new src/guest-home.tsx, src/gig-view.tsx, src/main.tsx (only if the boot sweep must also clear ended pass records), src/account.css (the guest home's rules, beside the pass sheet's), src/data-kinds.ts (describe `leadSheetsGuest`; reword `leadSheetsPendingInvite` and `leadSheetsPhoneOwner` for guests), new scripts/check-guest-no-account.ts, scripts/check-guest.ts (the flips below), package.json (one line). (12 files: the accept path crosses the invite, the sheet, the gig view and the shell.)

## Rule flips
At 106e0cd, in scripts/check-guest.ts: the case at 530-550 "opening a pass with no account leads to sign-up then the gig card, and there is no name-only path" (the :536 assert that the sign-in sheet says "as a guest", the :538 no-name-field assert, the :544 wait and :545 tap) becomes "opening a pass with no account shows the pass sheet and Join, with no sign-in screen and no name field" (keep :538's no-name-field assert); 551-568 "a signed-out visitor who opens a pass link can close the sheet and keep using the app" keeps its name and now closes the pass sheet, not the sign-in sheet (:551, :557 are the sheet-close lines); 569-583 "a pass ended while the visitor signs up says so kindly" becomes "a pass that ended before Join says so kindly"; the cookie seed at :508 (`Network.setCookie` for an account guest) stays for the account cases. Run and flip only if red for this reason: check-guest.ts 645-665 (the Bands scanner opens the guest sheet) and 666-674 (a band member is told they're in the band); scripts/check-ux-invite-links.ts 314-317 (an invite that ends while the visitor is on the sign-in screen: if it uses a guest code, it flips as 569-583 does); scripts/check-links.ts:30 and :560 ("Sign in to join the gig" is the gig room's refusal for a phone with no identity, not the invite: must stay). Find pins again with `node reports/signin-guest-plan-fable/measure-checks.mjs pins guest`. Anything else red: `REPIN-NEEDED <check>:<line> <reason>` and stop.

## Required test cases
- No account, online: open the invite link, the pass sheet shows the band, gig and end; Join; the gig view opens; at no point is `.account-sheet` in the page (assert after every step).
- The same from the in-app scanner path and from a link opened while another sheet is open.
- Relaunch with no signal: the guest home and the gig's charts open from the phone.
- Join with no answer (a stub that never answers, then a retry): one pass, the same `claimKey` sent twice, no `pass-claimed`.
- A guest phone at `#/songs`, `#/setlists`, `#/bands`, `#/messages`: the guest home, and nothing of My Songs or the built-in songs is in the page.
- The pass ends while the gig view is open, and while the app is closed: charts gone, the record gone.
- Revoked while away: the next open says the band ended the pass and offers Create account.
- An account signs in on the guest's phone: the account sees none of the guest's gig unless it holds a pass or is in the band; signing out shows the guest home again while the pass lives.
- Guest home and pass sheet at 360/390/768/1024/1280 px, light and dark: one line per row at 360 px, every control 44 px.
### Tests the reviewer will expect
- Happy path and one failure (code ended, revoked, wrong, taken) each with its words and no blank page.
- Settle before taps and reads; no fixed sleeps.
- Input variants: the link with `?query`, a trailing slash, opened twice.
- UI: 360/390 px phones, 768/1024 px tablets (Fold unfolded), 1280 px laptop, light and dark; theme tokens only; no gradients, glows, glassy panels or card stacks.
- Also run: build, check:guest, check:guest-identity, check:ux-invite-links, check:links, check:ux-gig-view, check:privacy, check:metronome-start, check:one-copy.
- Bite proof: the mutation that turns each case red (for "no sign-in screen": restore the `!account` branch for guest codes).

## Evidence checklist
| Objective | One proof |
|---|---|
| a guest joins with no sign-in screen | check:guest-no-account "join with no account" |
| offline open from the phone | check:guest-no-account "no signal" |
| a lost answer does not strand the guest | check:guest-no-account "join retried" |
| a guest sees only the gig | check:guest-no-account "nothing else" (four routes) |
| end and revoke clear the phone | check:guest-no-account "pass over" |
| guest and account on one phone do not leak | check:guest-no-account "shared phone" |
| screens fit, 44 px, light and dark | check:guest-no-account "screens" |
| new key on the privacy page | check:privacy |
| App.tsx net-zero | check:metronome-start G1 |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/signin-guest-phone worktree off origin/mls-int-20261113, after signin-guest-identity, signin-guest-week and session-end-keep-data have merged. Before starting, read context/INDEX.md (your laptop's cooks\context\INDEX.md, read only) and open only what this job needs. Never push, deploy, run wrangler, or touch Live, main, Brian's repo or Cloudflare Access. No secrets. Theme tokens only, 44 px hit boxes, one line at 360 px, light and dark; no gradients, glows, glassy panels or card stacks; screen words through the messages map, no internal labels; `useEscape` for Escape. Commit the new check first; each case red on the old code by name, then green 3 runs. Re-pin only the Rule flips sites above, only the assert your change forces, each logged under Rule flips in REPORT; any other red check: `REPIN-NEEDED <check>:<line> <reason>` and stop. App.tsx net-zero: check:metronome-start G1 (no more lines than the merge-base on origin/mls-int-20261113; change the existing invite effect and `guestPass` lines in place, new props on existing lines); no App.tsx line over 372 characters (measure on LF). If the code raises a product question, write it in QUESTIONS.md, commit, and stop. Named checks only, through `q`. Report: reports/signin-guest-phone/REPORT.md.
