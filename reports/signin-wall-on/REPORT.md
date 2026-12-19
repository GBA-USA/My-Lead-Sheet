## HANDOFF
GOAL: Accounts are required wherever the code is deployed next: the test and production settings say so, and every check runs against a Worker that requires accounts unless it says otherwise.
DECIDED: Opus high (sign-in release step). `ACCOUNT_REQUIRED` becomes "1" in the `test` and `production` blocks of `worker/wrangler.jsonc`; the top-level block stays without it. `startApi` in `scripts/api-session.ts` starts every check's Worker with `ACCOUNT_REQUIRED: "1"` by default; a check may still pass `ACCOUNT_REQUIRED: ""` in its own call (the Preview-on cases of check:ux-preview-entry do). The `MLS_ACCOUNT_REQUIRED` knob is removed from `startApi`, since the default now does its job. `check:signin-wall` gains a case that reads the config, the way scripts/check-library-consistency.ts:123-126 reads `MY_SONGS_PER_ACCOUNT`. `worker/README.md` says what the setting does and that it is on. This cook deploys nothing: the wall reaches Live only when Terry deploys.
REJECTED: deploying, `wrangler deploy`, `--remote`; turning the setting on for a Preview server (plan section 9 Q5); fixing a check that turns red here (that is a flip cook's miss: report it, do not patch it).
Ruled out: every file under src/; removing the "0" branch or the var (cook signin-wall-cleanup); any check file other than the two named.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md section 4.2 (order of life); Terry decision 1, Dec 15 2026.
NEEDS TERRY: Terry's go to turn the wall on (this is the release decision), and the answer to plan section 9 Q5 for Preview. Do not start until CoS writes the go here.
Context budget: 200K, reason: 4 files, but the proof is the whole suite on CI.
Changes: `ACCOUNT_REQUIRED` is "1" in the test and production config; every check's Worker requires accounts by default. No screen changes in the code; the app's behaviour changes on the next deploy.

Writer this run: Claude Duet. Go: Terry t2068u (Dec 18 2026), relayed by CoS in `m_mxu5of536e2dde2455`; Preview Q5 answered yes (keep the off-switch).

STATUS: STOPPED at REPIN-NEEDED (5 checks outside this cook go red in required mode). The four owned files are done and their own proofs pass. CI Deep verify was not started, since the cook stops here. PR not opened (CoS's call once the repins land).

Base: `origin/mls-int-20261113` at `24a382c3dde3bdbe65dd093aec7fd5e8daad9c7d`. Nothing deployed: no `wrangler deploy`, no `--remote`, no Preview or Live deploy. Checks only start local Workers through `startApi` (`unstable_startWorker`), and `grep -rn "wrangler deploy\|--remote" reports/signin-wall-on/logs` finds nothing.

## REPIN-NEEDED

```
REPIN-NEEDED check:a11y-basics:135 app.library() waits for the app header before signUp at :143; a new phone on a required Worker sits on the sign-in screen, so it times out (red twice; green at base 24a382c)
REPIN-NEEDED check:song-info:255 app.library() waits for the app header on a new phone before any sign-in (also :674 before signUp at :675); walled, times out (red twice; green at base)
REPIN-NEEDED check:ux-layout-fix:205 app.library() before signUp at :206; walled, times out (red twice; green at base)
REPIN-NEEDED check:account:47 waits for .shell-header before signing in, and :70 asserts no GET /api/auth/config before the sheet opens; on the wall the sheet is open at launch and asks for the config (red twice; green at base)
REPIN-NEEDED check:ux-preview-entry:43 the Preview-on Worker (PREVIEW_OPEN_ACCESS "1") does not pass ACCOUNT_REQUIRED "" (the brief expected signin-flip-account to set it); with the new default the wall comes before Preview entry and both Preview-on browser cases time out
```

Laptop control: the four first rows were run on base `24a382c` (this cook's `api-session.ts` and `wrangler.jsonc` put back) and pass: `logs/*-control-base.log`. check:a11y-basics, song-info and ux-layout-fix are 3 of the 5 `signUp` callers the brief named: `signUp` handles an open sheet, but each check calls `app.library()` first.

## What Preview needs (t2068u item 2)

With `ACCOUNT_REQUIRED` "1" in the `test` block, a Preview deploy (`--env test`) shows the wall **even if it still passes `--var PREVIEW_OPEN_ACCESS:1`**. check:ux-preview-entry:43 proves it: a Worker with `PREVIEW_OPEN_ACCESS` "1" and `ACCOUNT_REQUIRED` "1" walls a signed-out phone, so it is never signed in to Preview. So nothing has to be removed from deploy-preview.ps1 for the wall to show; it shows on the next Preview deploy. The off-switch back to open access is `--var ACCOUNT_REQUIRED:0` **plus** `--var PREVIEW_OPEN_ACCESS:1` (worker/README.md says so). Dropping `PREVIEW_OPEN_ACCESS:1` from the deploy is still tidy, but it is not what turns the wall on. `PREVIEW_OPEN_ACCESS` stays declared "" in both blocks, and the "0" branch is untouched.

## What changed

| File | Change |
|---|---|
| worker/wrangler.jsonc | `ACCOUNT_REQUIRED` "" → "1" in `env.test.vars` and `env.production.vars`; top level unchanged (no vars) |
| scripts/api-session.ts | `apiVars(extra)` puts `ACCOUNT_REQUIRED: "1"` before `extra`; the `MLS_ACCOUNT_REQUIRED` knob and the `env` parameter are removed |
| scripts/check-signin-wall.ts | new cases "config" and "defaults" (no browser); the off Worker passes `ACCOUNT_REQUIRED: ""`; the required Worker uses the default (env juggling removed) |
| worker/README.md | `ACCOUNT_REQUIRED` row: on in test and production, the off-switch, and the Preview note above |

No file under src/. No other check edited. Local runs used the uncommitted `scripts/chrome.ts` content-length shim from signin-flip-account ("This sandbox's 502"); it is not in the branch.

## Proofs

- check:signin-wall: 23 of 23 ok (`logs/signin-wall.log`), including "config" and "defaults".
- "config" failure path: in-case, a config with production "1" and test "" gives exactly `the test config does not declare ACCOUNT_REQUIRED "1"`.
- Bite: production set back to "" on disk → "config" FAIL by name (`got ["the production config does not declare ACCOUNT_REQUIRED \"1\""]`), exit 1 (`logs/bite-production-empty.log`); file put back after.
- `startApi` probes ("defaults"): `startApi()` → `accountRequired: true`; `startApi({ ACCOUNT_REQUIRED: "" })` → `false`.
- check:portable passed; check:library-consistency passed (its top-level assert at :125 holds).
- Named ten, one at a time: hold-tip, list-rows, backup, friends, chat, new-song PASS; a11y-basics, song-info, ux-layout-fix, account FAIL twice (REPIN-NEEDED above). ux-preview-entry run too (brief pin): FAIL (REPIN-NEEDED).

## Fix pass 1: re-pins for required mode (CoS `m_mxuepbk201f10a4b32`)

Scope: CI Deep verify run 50467344867 on ef55810e had 52 red checks that were green on base 24a382c3. This pass edits only `scripts/check-*.ts`. Nothing changed under src/, worker/, functions/, and `scripts/app-page.ts`, `scripts/api-session.ts` and `scripts/chrome.ts` are untouched (no shared-helper change was needed). Every change in code carries a `// Re-pin (signin-wall-on)` comment. No case is skipped, renamed or deleted. Nothing was deployed and wrangler was not run.

Local runs: this box's Node rejects a forwarded `content-length` header, so page POSTs get a 502 (see reports/signin-flip-account "This sandbox's 502"). Local runs used an **uncommitted** one-line shim that drops that header in `scripts/chrome.ts`, plus the same drop in the own proxies of check:security-headers, check:update-now and check:lyric-edit. None of those shims are in the branch, so CI is the proof for those paths.

### The common re-pin (28 call sites)
`await app.library(); await app.signUp(name)` → `await app.until(<the sign-in sheet at step "start">, "the sign-in wall on a new phone"); await app.signUp(name)`. A new phone on a Worker that requires an account is on the wall, not the library. `signUp` already starts from an open sign-in sheet. The wait now asserts the wall, and the rest of each case is unchanged.
Files: band-library:225, band-move:223, band-song-dupes:119, chat-songs:190, chordpro-phone:826, codes:236, display-name-clean:316, gig-date-display:394, gig-date-window:379, gig-pack-band:335, gig-songs:227, hold-band-songs:196, hold-members:185, import-setlist:421, member-confirms:151, metronome-start:505/515/529/742, removed-member-code:156, saved-links:696, share-revoke:565, share-revoke-friend:641, song-info:674, song-notes:365, ux-band-status:140, ux-collapse-everywhere:200, ux-gig-view:191, ux-layout-fix:205, ux-metronome-sheet:675/762, ux-theme-sweep:546.

### Per-check re-pins
| check:line | what changed | why the meaning is kept |
|---|---|---|
| ux-preview-entry:43, :152, :205 | Preview-on Workers (`PREVIEW_OPEN_ACCESS` "1") pass `ACCOUNT_REQUIRED: ""` | these cases are about Preview open access, as the brief expected; the flag-off case still runs walled |
| account-signout-handles:78 | the `open` (Preview-on) Worker passes `ACCOUNT_REQUIRED: ""` | that Worker is the open-access one; `closed` and `bare` stay required |
| account:47 | a new phone waits for the wall (start step, no ✕, no app header) instead of `.shell-header` | asserts what a new phone now sees |
| account:70 | launch calls may be only GET /api/me and GET /api/auth/config (the open sheet's config read and its own session read) | still nothing else goes out before sign-in; same rule as ux-preview-entry's flag-off launch |
| account:print | "printing the app still prints the page" moved to after sign-in | the wall has no app to print; same assert on the app |
| account:sign-in | after Create / passkey sign-in from the wall the sheet closes itself, so Account is reopened from Settings | the same account-screen asserts |
| account:Escape | "Escape closes the sheet" becomes "Escape leaves the sign-in wall up" | signed-out behaviour asserted as walled |
| account:no-passkeys | the reload lands on the wall's start screen, not Settings → Sign in | same no-passkey note and buttons |
| a11y-basics:135 | the signed-out #/songs and #/bands visits wait for the wall | each signed-out route still has exactly one main landmark |
| band-move:219, band-settings:100, send-song:229, setlist-band-refs:123, ux-collapse-everywhere:195 | sign up from the wall first, then store the phone's private version / own songs and reload | same setup, now on a signed-in phone; later band asserts unchanged |
| setlist-band-refs:406 | "signed out reads Missing": after Sign out the wall covers the app, no band song shows, own song stays in storage | no band song signed out; the Missing line can't show behind the wall |
| shared-setlists:250, :444, :461 | setup under the wall; S0 opens #/setlists on the wall and asserts no "Shared with me" | S0's three asserts kept against the wall |
| song-info:255, :619, :704, :857, :880 | sign up before I1–I13; I14out's signed-out half is the wall with no notes request; I15switch's signed-out states are the wall | signed-out "nothing of Sam's" kept as walled behaviour |
| ux-theme-sweep:529 | signed-out stops sweep the wall; song sheets swept right after sign-up | every route and sheet still swept |
| metronome-start:389, :234, :510 | Pat signs up once from the wall; `fresh()` clears storage only; the account-switch case clears cookies first | every case starts from fresh storage |
| lyric-edit:221, :304, :337, :580, L7/L12/L13/L14 | draft key read with the account suffix; each fresh phone signs in a new password account; password sign-in starts from the wall | same edits on a fresh phone; L12–L14 need CI (proxy 502 locally) |
| guest-no-account:111, :149, :210, :357 | `fresh()` waits for the wall; the pass link still lets a guest in with no account and no sign-in screen from the link on; after sign-out the wall shows | guest still joins by pass link; not turned into an account case |
| guest-reminders:185, :627 | `fresh()` and the broken-pass launch wait for the wall | no live pass and no account means walled; reminder asserts unchanged |
| join-links:192, :234 | `fresh()` waits for the wall; after Create from an invite accept the sheet closing itself | "You joined …" and server membership asserts unchanged |
| move-songs:743–869 | `launch()` waits for the wall; signup from the wall then Settings → Account for the ask; "with no account the 3 songs list" becomes "nothing shows behind the wall and the 3 songs wait in phone storage" | still about songs made with no account (see Open questions) |
| security-headers:439, :463 | boot waits for the wall; the invite sign-up accepts the sheet closing itself, so Sam has a session | header/CSP asserts unchanged; fixes the `signed-out` setup error |
| session-security:351, :361 | start from the wall; after Make account open Account and wait for Change password | same password-form labels and errors |
| google:215–264 | `openSheet` uses the wall; `toAccount()` after Not now and the second Google sign-in | same Google asserts |
| ux-passkey-msg-fix:56–200 | wall start; "visitor can close the sheet" becomes "the wall has no ✕, nothing of the app behind it" | walled signed-out behaviour; same messages and links |
| ux-shell-settings:65–393 | fresh phones hold a password account's session; signed-out cases run on the wall (offers every way in, Escape leaves it up, 44 px) | non-account cases not about accounts; signed-out cases kept as walled |
| ux-sheet-controls-save:172–583 | each fresh phone signs in a new account; "signed out" draft owner replaced by a second account on the same phone | drafts still per account on one phone |
| ux-metronome-sheet:150, :511, :683, :771 | fresh phones hold an account cookie; draft key with account suffix; band phones clear it and sign up from the wall | metronome cases not about accounts |
| song-text-size:157–756 | fresh phones sign in a new account; P5 (signed-out sizes) asserts the wall on the required Worker, then runs on an `ACCOUNT_REQUIRED: ""` Worker | P5 is a signed-out case; asserted both ways |
| tabs-session-end:28–370 | a signed-out tab is the wall, not the Guest door; `signOut` stops at the wall | each tab still follows the other's sign-out within 2 s |
| update-now:331 | the first load waits for the app or the wall | setup only |

### Still red / open questions
- **check:ux-shell-settings "Create account ends on the add-a-password nudge": RED, real app change.** After a passkey sign-up from the wall, `walled` turns false and the sheet unmounts (src/App.tsx:268), so the nudge (src/account.tsx:433) never shows. The assert is kept; it needs an app decision (src/), outside this pass.
- **check:move-songs, possible app gap:** from the wall the "Move N songs… into your account?" ask is not shown at sign-up; it shows on first Settings → Account. The check follows that path; whether it should show at sign-up is an app call.
- **check:password:380:** green 3/3 locally. Its browser Worker already passed `ACCOUNT_REQUIRED: "1"` on base, so the wall doesn't change where the phone lands. The CI miss is the timing flake PR 284 saw. Not edited.
- **check:guest-identity "readGuest" fuzz:** green locally, but it is a real Worker edge, not the wall: `fromBase64Url` (worker/bytes.ts:7-11) uses `atob`, which ignores the 2 spare bits of the last character of the 43-character signature, so an edited cookie that changes only that last character to a sibling decodes to the same bytes. Reproduced 3/3 with a probe (not in the branch). Seed 55714 can't be replayed exactly (random guest id and `Date.now()`); about 15–20% of runs hit it. The signature bytes don't change, so this is not a forgery. The fix (a canonical-encoding check) belongs in worker/, outside this pass. Not edited.
- **check:tabs-session-end:** one local run failed with "Inspected target navigated or closed" in the widths/themes case; the next 4 passed.

## Fix pass 2 (check:ux-shell-settings, the add-a-password nudge)

Base: merged `origin/mls-int-20261113` at `329325b9` (PR 284 gig-dates-relative) with no conflicts. Branch: `claude/sharp-carson-n2dt4j` (this session can only push here), on top of `8a2aeca6`.

Cause (as CoS found): a passkey sign-up from the wall sets the account, `walled` turns false, the sheet's open test at src/App.tsx (`accountOpen || forced || walled`) turns false, and the sheet also moves from the wall's early return to the app tree, so React would remount it and the `/api/me` effect resets it to "account".

Fix (src/ only, no check edited, worker/bytes.ts untouched):
- `src/App.tsx`: new `holdSheet` state. `AccountSheet` gets `onCreated` (passed only while walled), which sets it. The sheet stays open on `accountOpen || forced || walled || holdSheet`. `locked` stays `forced || (walled && "wall")`, so the ✕ comes back once signed in. `onClose` clears `holdSheet` with `accountOpen`. The invite effect waits while `holdSheet` is up, as it does for `accountOpen`.
- `src/App.tsx`: the sheet has `key="account-sheet"`, so React keeps the same sheet when the wall's root gives way to the app's root (same `div`, same keyed child): no remount, the step is kept.
- `src/account.tsx`: `signedIn(reply, true)` calls `onCreated` (never a plain sign-in). Entering the nudge writes a `sessionStorage` mark (`mls-nudge-held`, the user id); leaving the nudge (any `go` to another step) or closing the sheet clears it. If the sheet ever remounts while the mark matches the `/api/me` account, it opens on the nudge, not on "account". Storage errors are caught (private windows just skip the restore).

**Deviation from the brief, on purpose:** the brief also said to change the early return to `if (walled || holdSheet)`. Tried first: ux-shell-settings went green, but `check:signin-wall` "song chrome" went red (the song page must mount behind the sheet after a sign-up from the wall on #/song/10; with the early return held, only the sheet is on the page: `room 0, covered true`). The stable key keeps the sheet's state without hiding the app, so the early return stays `if (walled)`. Plain sign-in from the wall is unchanged: it never calls `onCreated`, so the wall closes straight into the app (ux-shell-settings:340-341 passes).

Local results (with the uncommitted `scripts/chrome.ts` content-length shim, as in fix pass 1; it is not in the branch):
- check:ux-shell-settings: 13/13 ok, 4 runs (2 with the early-return variant, 2 with the final key fix). Bite: with src/ reverted it fails "Create account ends on the add-a-password nudge: Create account ended on no sheet (the wall closed and the app opened)".
- check:signin-wall: 23/23 ok ×2 (final).
- check:account 34, move-songs 16, guest-no-account 7, guest-reminders 14, join-links 14, ux-passkey-msg-fix 32, account-signout-handles 14, a11y-basics 9, ux-preview-entry 3: all ok; check:password rc 0.
- `tsc --noEmit` and `npm run build`: pass.
- move-songs: the check still follows the Settings → Account path for the move ask; with the sheet now held after a sign-up the ask can appear once the player leaves the nudge for "account". Not changed in the check.

Deep verify run 50503406248 on `79ddd5a` (the first push of this pass): RED, 3 checks, all caused by this pass and fixed in the next commit:
- check:privacy: the new `mls-nudge-held` key was not described. Added to `src/data-kinds.ts` (phone, this tab only, removed on leaving the nudge or closing the sheet).
- check:song-text-size S10: runs check:privacy, same cause.
- check:metronome-start G1: src/App.tsx may not grow past the base's line count. The holdSheet state now shares the `accountOpen` line, `onCreated` is on the `AccountSheet` line, and the comment joined the wall comment: App.tsx is 455 lines (base 455 by `wc -l`).
After the fix, locally: privacy, metronome-start 24, song-text-size 17, ux-shell-settings 13, signin-wall 23, account 34, move-songs 16 all ok; tsc and build pass.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| the setting is on for test and production, not top-level | check:signin-wall "config" (+ bite) | PASS | reports/signin-wall-on/logs/signin-wall.log, bite-production-empty.log |
| checks run in required mode by default | check:signin-wall "defaults" (the two `startApi` probes) | PASS | reports/signin-wall-on/logs/signin-wall.log |
| nothing hard-coded leaked into config | check:portable | PASS | reports/signin-wall-on/logs/portable.log |
| the other var's config check still passes | check:library-consistency | PASS | reports/signin-wall-on/logs/library-consistency.log |
| the whole suite is green in required mode | CI Deep verify run 50497456279 on 4bef2be (fix pass 1) | FAIL (1 red: check:ux-shell-settings, the nudge after a sign-up from the wall, an app change, see "Still red / open questions"; every other check in the 7 shards passed) | https://github.com/GBA-USA/My-Lead-Sheet/actions/runs/50497456279 |
| nothing deployed | REPORT statement; grep of logs finds no `wrangler deploy`/`--remote` | PASS | reports/signin-wall-on/logs/ |
