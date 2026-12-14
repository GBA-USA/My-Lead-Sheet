## HANDOFF
GOAL: Sign out asks first when the account would be lost, a signed-out tab does not reuse the last person's @name, and reserved @names cannot be registered.
DECIDED: Opus high (sign-in is a hard-gate path). Confirm on sign-out only when the account has no way to sign back in (ways list empty; on Live every account has one, directory-account.ts:163). Prototype first: about 22 existing checks tap Sign out once (files matching "Sign out" in scripts/: check-account, -auth, -backup, -bands, -friends, -gig-check-in, -gig-plan, -google, -library-consistency, -list-rows, -password, -save-on-exit, -setlist-band-refs, -setlist-builder, -settings-panel, -shared-setlists, -song-info, -song-text-size, -tab-retire, -ux-invite-links, -ux-passkey-msg-fix, -ux-shell-settings); count how many of their accounts fall in the ask case. If any would change, stop and write REPIN-NEEDED with the count, no re-pins. Trace D21's prefill first and drop it if it does not reproduce. Reserved list is short and in one place.
REJECTED: changing the sign-in methods, passwords or lockout rules; a login wall.
Ruled out: Preview auto-accounts (D1, held); the signed-out /api/me probe (D19, held).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET2 D3 (G P0-2, M#1), D21 (G P2-1, P2-2), D25 (C P2-18), re-read at your start head: src/account.tsx:301-306 and :549-554 (Sign out acts at once); :93-117 usePreviewEntry; src/handle.ts (no reserved list); worker/directory-account.ts:111-120 (handle from display name) and :131-134 pickedHandle (a typed @name, used by password create at :455-463); passkey and Google derive the handle from the display name via freeHandle (:113), so a reserved base falls through to the next free name.
NEEDS TERRY: none.
Decisions locked (planning grill): none needed (Terry go, Dec 13 1:01 AM ET, pt1718u).
Context budget: 200K
Changes: Sign out and Sign out everywhere ask in the no-way-back case; handle check refuses admin, root, support and similar; sign-in @name starts blank after another user signed out.

---

# account-signout-handles: REPORT

Branch `cook/account-signout-handles`, off `origin/mls-int-20261113` at 4dce155. Laptop cook (Windows, Edge as `CHROME`). Not pushed.

Commits:
- f97c2c2: commit 1, the new check and its package.json line (red on base)
- fdfadf7: the fix (plus two test-only fixes to the check, said below)
- 849f141: lint and format of the new lines
- 93e87f0: one type guard for a typed @name (a duplicate guard let mutation M8 survive)

`pstack:poteto-mode` could not be loaded: the Skill tool refuses it ("disable-model-invocation, user-invoke only"). I worked the brief directly.

## Prototype: how many existing Sign out taps fall in the ask case

**Corrected in fix pass 2: 1, not 0.** Fix pass 2 stopped with REPIN-NEEDED check:new-song-draft:584. That is resolved in fix pass 3 by the CoS MAY-RE-PIN (see "Rule flips" and "Fix pass 3" below). My count below looked only at accounts the Worker makes. check:new-song-draft runs no Worker. Its own `/api/me` mock names Ana and Ben with `ways: []` (scripts/check-new-song-draft.ts:276-277), and case 6 taps Sign out on Ben at :584. CI Deep verify caught it at dfa7a5b.

The first count, kept as written (0, wrong for that one check):

- The ask case is an account whose ways list is empty. Every `insertUser` caller but one adds a way in the same transaction: Google at directory-account.ts:285, passkey at :344 and password at :463. The exception is `POST /api/preview-enter` (:417), which has no way. `removeWay` refuses the last way (:163). So only Preview accounts have no way back.
- A grep for "Sign out" in scripts/ finds 26 check files, 4 more than the brief's 22: band-dead-ends, hold-tip, new-song-draft and songs-signed-out-prompt.
- Only two checks turn Preview on (`PREVIEW_OPEN_ACCESS: "1"`): check:ux-preview-entry and check:band-dead-ends.
  - check:ux-preview-entry never taps Sign out and never calls `/api/auth/sign-out`.
  - check:band-dead-ends taps Sign out only on passkey accounts: `freshPlayer` → `app.signUp` for Dana Reed (:134), Eli Park (:317) and Jon Hale (:340). It never signs out the Preview account entered after Dana signs out.
- Every other check signs in with a passkey (`app.signUp`, `Phone.createAccount`), a password (`passwordPlayer`, the password screens) or mock Google. Each has at least one way.

## D21 prefill: traced, and it reproduces

`AccountSheet` mounts only while it is open (App.tsx:350), so closing and reopening the sheet starts it blank. The leak happens inside one open sheet. Person A signs in, or makes an account, then taps Sign out. `signOut` went to `start` through `go()`, which clears the password only. `name` and `handle` stayed set, so the next person who tapped "Sign in with a password" saw A's @name. "Make a password" also kept A's @name, because `go` keeps `current || handleFromName(name)`.

On base 4dce155 the "prefill" case fails with "the next person's @name box is blank, not Pat's @name". The behavior is in scope, not dropped.

## What changed

- `src/handle.ts`: `RESERVED_HANDLES` holds 12 exact @names (admin, administrator, root, support, help, staff, moderator, mod, system, official, security, team). `reservedHandle(value)` reads a value the way the Directory stores it, through `normalizeHandle` (no leading @, any case, anything not a string reads as ""). This file is the one home of the list. Exact names only: @rootbeer and @adminton stay free.
- `worker/directory-account.ts`:
  - `pickedHandle` (password create) throws `Refused("handle-reserved")` (400) after the 3-to-20 a-z0-9 test. The type check is `normalizeHandle`: a non-string reads as "" and is refused `bad-handle`.
  - `freeHandle` (passkey create options and finish, Google sign-up) treats a reserved @name as taken, so "Admin" becomes admin2.
  - SQL is unchanged and parameterized: the change adds no query.
- `src/account.tsx`:
  - New step `sign-out`. Sign out and Sign out everywhere go through `askSignOut`. When `account.ways` is empty, it shows "Sign out?" / "You will lose this account. It has no other way to sign back in." with **Keep** (back to the account screen) and **Sign out** (sends the path the player tapped). Any other account signs out in one tap, as before.
  - `signedOutHere()` clears `name` and `handle` on Sign out, on Delete account, and on a `signed-out` refusal.
  - `MESSAGES["handle-reserved"]` = "That @name is kept for the app, so nobody can take it. Pick another."
  - The ask reuses the existing `account-note`, `account-row`, `account-primary` and `account-secondary` classes, all theme tokens. No CSS changed.
- `scripts/check-account-signout-handles.ts` (new) and its package.json line.

Not changed: sign-in methods, passwords, wait and lockout rules, and Preview entry (D1). No login wall.

## Test-only fixes after commit 1 (in fdfadf7)

1. The "no way back asks" case expected a second Preview account right after the first signed out. `usePreviewEntry` enters only once per launch, so the case now reloads first.
2. The "prefill" case's last assert looked at the @name box after the *same* visitor (Rae Lin) had typed a name, which is that visitor's own typing, not a leak. I dropped that one assert. The leak asserts (after Pat and after Quinn sign out) stay.

## Required cases: red on base, then green 3 runs

| Case (check:account-signout-handles) | Base 4dce155 | Head |
|---|---|---|
| one tap: a password account signs out with one tap, no ask | ok (guard; bites under M2) | ok ×3 |
| prefill: after sign-out the @name box and the name box are empty for the next person | **FAIL** "not Pat's @name" | ok ×3 |
| no way back asks: a Preview account … asks before Sign out and Sign out everywhere; Keep keeps it | **FAIL** (no sign-out screen) | ok ×3 |
| no way back asks: the ask fits at 360, 390, 768, 1024 and 1280 px, light and dark | **FAIL** (no sign-out screen) | ok ×3 |
| reserved: raw register requests for admin and its case and @ variants are refused, with and without headers | **FAIL** (`admin` registered, 200) | ok ×3 |
| reserved: an ordinary name still registers, and the route checks the @name's type and length | ok (guard; bites under M7 and M8) | ok ×3 |
| reserved: Face ID sign-up named Admin or Root gets the next free @name, never the reserved one | **FAIL** (no reservedHandle) | ok ×3 |
| reserved: a seeded 500-name loop over handleFromName and the reserved check | **FAIL** (no reservedHandle) | ok ×3 |

Base log: `20261213-194250-334982-red-base.log` (exit 1, 6 failed).

"With and without headers" means three requests per name: the app's headers (Origin and JSON content-type) get 400 `handle-reserved`; Origin with no content-type also gets 400 `handle-reserved`; no headers at all is refused, with no account. Then a password sign-in as @admin, @root and @support answers 401, so no account was made.

The 500-name loop is seeded (mulberry32, seed 20261213). 100 names are reserved words with random case, a leading @ and spaces, all refused. 400 are syllable names, about 57 of them with a reserved word inside ("samadmin"), all free. For every name it asserts that `handleFromName` gives a-z0-9 of at most 20, and that `reservedHandle` ignores case and @. Then 12 seeded Face ID sign-ups from reserved display names go through the real Worker; none lands on a reserved @name.

Screens: the ask at 360, 390, 768, 1024 (Fold unfolded) and 1280 px, in light (`data-theme=day`) and dark (`stage`). The assert covers no sideways scroll, both buttons inside the sheet and at least 30 px tall, and text that differs from its background. Shots are in `shots/ask-<width>-<light|dark>.png`; I looked at 360 dark and 1280 light.

## Bite proof (mutations, `mutate.mjs`, run at the final head)

| Id | Mutation | Case that turns red |
|---|---|---|
| M1 | account.tsx `askSignOut`: `account && account.ways.length === 0 ?` → `false ?` (never asks) | no way back asks |
| M2 | same condition → `account ?` (always asks) | one tap |
| M3 | account.tsx `signedOutHere`: drop `setHandle("")` | prefill |
| M4 | directory-account.ts `pickedHandle`: drop the `handle-reserved` throw | reserved: raw register |
| M5 | directory-account.ts `freeHandle`: drop `&& !reservedHandle(handle)` | reserved: Face ID |
| M6 | handle.ts `reservedHandle`: `includes(normalizeHandle(value))` → `includes(String(value))` | reserved: a seeded 500-name loop |
| M7 | directory-account.ts `pickedHandle`: `{3,20}` → `{1,40}` | reserved: an ordinary name (length) |
| M8 | handle.ts `normalizeHandle`: drop the `typeof value === "string"` guard | reserved: an ordinary name (type) |

At 93e87f0, all 8 bite (each run exits 1 with the named case FAIL): `20261213-195834-335748-final-mutate.log`. Per-case lines are in `mutate-results.txt`.

An earlier run at 849f141 had M8 survive: `mutate-results-849f141.txt`. At that head `pickedHandle` also had its own `typeof`/length line, a second guard that made `normalizeHandle`'s guard unreachable at the route. That line changed no behavior (a non-string already reads as "" and fails the 3-to-20 test), so 93e87f0 removes it and leaves one guard, which M8 now proves.

## Other checks run (named, through q)

| Check | Head | Exit | Log |
|---|---|---|---|
| check:one-copy | fdfadf7 | 0 | 20261213-194712-335227-reg-one-copy.log |
| check:account | fdfadf7 | 0 | 20261213-194714-335256-reg-account.log |
| check:ux-preview-entry | fdfadf7 | 0 | 20261213-194727-335291-reg-ux-preview-entry.log |
| check:password | fdfadf7 | 0 | 20261213-194814-335338-reg-password.log |
| check:account | 93e87f0 | 0 | 20261213-200526-336325-final-reg-account.log |
| check:one-copy | 93e87f0 | 0 | 20261213-200546-336371-final-reg-one-copy.log |
| npm run build | 93e87f0 | 0 | 20261213-200311-336002-final-build.log |
| check:account-signout-handles ×3 | 93e87f0 | 0, 0, 0 | 20261213-200331-336063-final-green-1.log, 20261213-200405-336122-final-green-2.log, 20261213-200438-336209-final-green-3.log |

Not run here: the other 22 Sign-out checks. The prototype above said none of their accounts reaches the new ask. That was wrong for check:new-song-draft (fix pass 2). CI Deep verify on Linux is the gate for the full suite (CLAUDE.md: no full verify on the Windows laptop).

## Lint and format

package.json has no `lint` script, only `lint:report`. On my changed files:
- ESLint: the new check, mutate.mjs and handle.ts are clean. account.tsx has 1 error and 7 warnings, and directory-account.ts has 1 error, on base and on head alike. Those lines predate this branch (account.tsx:73 empty catch, directory-account.ts `_` unused); I left them alone to stay inside the brief.
- Prettier: the new check, mutate.mjs and handle.ts are clean. account.tsx, directory-account.ts and package.json already differ from Prettier on base. Every line I added there matches Prettier's output.

## Rule flips

One, made in fix pass 3 after the CoS named it MAY-RE-PIN (before that, none):

- `scripts/check-new-song-draft.ts:584` (case 6, account switch). Its mock accounts Ana and Ben keep `ways: []`, so Sign out now opens the "Sign out?" ask, as the brief decided.
  - Before: tap Sign out, then wait for step `start`.
  - After: tap Sign out, wait for step `sign-out` (the ask), tap the ask's Sign out, then the same wait for step `start`.
  - Kept as is: `ways: []`, and every other assert in the check.

## Paperwork

The first pass logs are under `C:/Users/order/cooks/runs/My-Lead-Sheet_account-signout-handles_20261213-193651/tool-logs/`. Each later pass gives full log paths in its own section and EVIDENCE rows. The EC row is `EDGE-CASES-row.md`: EC-171 (fix pass 1) and EC-217 (fix passes 2 and 3). A grep -l across all the cooks report folders and EDGE-CASES.md finds EC-217 claimed only here.

## Fix pass 1 (self-check FAIL at 9ca2970)

`/pstack:poteto-mode` was typed by the runner this time, so the skill loaded. Principles used: Test Behavior, Not Implementation (the new case reads the words the player sees in `.account-error`, not the server reason; the 500-name loop's else branch now asserts "free" from the requirement instead of restating `list.includes`), and Laziness Protocol (the suggestion fix is one 4-line function in account.tsx, no new export, no change to the Worker).

| Finding | What I did | Red before | Green after |
|---|---|---|---|
| P2 `handle-reserved` words unguarded | New case "reserved: in the app the name Admin suggests admin2, and a typed @admin is refused in plain words". It goes Sign in > New here? > name Admin > Make a password, types `@Admin` over the suggestion, taps Make account, and asserts `.account-error` reads exactly "That @name is kept for the app, so nobody can take it. Pick another.", the sheet stays on Make a password, and no account was made. Then a second pick (`adminfan`) makes the account. | The words already show at 9ca2970 (that assert passes there), so the fail-before is by mutation: M9 deletes the `MESSAGES` line and the case must go red | M9 bites |
| P3 make-password box suggests a reserved @name | `src/account.tsx` `suggestedHandle(name)`: the name's @name, or that plus `2` when it is reserved, the same name Face ID and Google sign-up land on (`freeHandle`). Same new case, last assert: the box shows `admin2` | FAIL at 9ca2970 code: `'admin' !== 'admin2'` (red-head log) | ok; M10 (drop the `2`) bites |
| P3 tautological assert in the 500-name loop | The else branch now asserts `reserved(suggested) === false`: syllable names never spell a reserved word, and one buried in a longer name stays free | (test-only) | ok; M6 still bites |
| P3 Delete account call site untested | New case "prefill: after Delete account the name and @name boxes are empty for the next person" (makes Tess Vane in the sheet, deletes, then checks the name box is blank and the next name suggests umareyes) | passes at 9ca2970 (behavior was right); M11 (Delete goes to start without `signedOutHere`) must go red | M11 bites |
| P3 Sign out everywhere one tap untested | The "one tap" case now also signs Pat back in and taps Sign out everywhere: straight to start, no ask, `/api/auth/sign-out-everywhere` sent, signed out | passes at 9ca2970; M12 (the everywhere button always asks) must go red | M12 bites |
| P3 `signed-out` refusal call site | Not added. Reaching it needs the server to refuse `signed-out` mid-sheet, which no route here does on demand; it shares `signedOutHere` with the two call sites now tested | | |
| P3 1440 px shot | Not added. The brief names 360 to 1280; REVIEW.md's 1440 is outside it | | |

Red run at 9ca2970 code with the new cases: `20261213-201710-337181-red-head.log` (exit 1, 1 failed: the admin2 suggestion; the other 10 ok, the words included).

ESLint on account.tsx: the same 1 error and 7 warnings as base, none on the new lines. Prettier clean on the check and mutate.mjs. `tsc --noEmit -p .` exit 0.

Proof runs (after this paperwork is committed): check:account-signout-handles ×3, mutate.mjs M1 to M12, check:account, check:one-copy. Results at 8bd38e1: check:account-signout-handles exit 0 three times (10 of 10 ok each); mutate.mjs M1 to M12 all BITE (exit 1 with the named case FAIL); check:account exit 0 (20261213-202941-337818-fix1-reg-account.log); check:one-copy exit 0 (20261213-202951-337848-fix1-reg-one-copy.log). Log names are in the EVIDENCE rows marked fix pass 1.

## Fix pass 2 (CI Deep verify FAIL at dfa7a5b): REPIN-NEEDED, stopped

`/pstack:poteto-mode` could not be loaded this round: the Skill tool refuses it (disable-model-invocation). I worked the brief directly.

REPIN-NEEDED check:new-song-draft:584 Sign out on a mock account with `ways: []` now opens the "Sign out?" ask (step `sign-out`), so the wait for step `start` times out. Re-pin count: 1 tap in 1 check.

**Reproduced on this head first.** check:new-song-draft at dfa7a5b on the laptop (Edge): exit 1, 3 failed. Case 6 says "timed out waiting for signed out", and cases 7 and 8 fail after it because the page is left on the ask. Cases 1 to 5 are ok. Log: `C:/Users/order/cooks/runs/My-Lead-Sheet_account-signout-handles_20261213-212149/tool-logs/20261213-212237-341426-new-song-draft-head.log`. This matches CI: the same check, failed again after one fresh rerun.

**Cause.** The check runs no Worker. Its own `/api/me` mock answers `ANA = { …, ways: [] }` and `BEN = { …, ways: [] }` (scripts/check-new-song-draft.ts:276-277). Case 6 opens Account and taps Sign out (:584), then waits for `dataset.step === "start"` (:585). The brief's decided rule is to ask exactly when the ways list is empty (src/account.tsx `askSignOut`). So this mock account gets the ask, and the ask is the right answer for it. On Live a non-Preview account always has a way (`removeWay` refuses the last one), so the mock describes an account only Preview makes.

**Recount, all of scripts/.** Of the 14 files with a `ways: []` mock account, only check-new-song-draft taps Sign out. check-unsaved-edit-guard says "the sign-out" only inside a song label (:527). The other 12 never sign out. So the count is exactly 1.

**Why I did not fix it.** There are two possible fixes, and the rules forbid both:
- Re-pin check:new-song-draft: give Ana and Ben a way (for example `ways: [{ kind: "passkey", … }]`), or tap Sign out again on the ask. The file is not in the brief's owned files and is not named MAY-RE-PIN. The brief says: "If any would change, stop and write REPIN-NEEDED with the count, no re-pins."
- Change the product so this account signs out with no ask. The phone has nothing but `ways` to tell a Preview account apart (accountView sends no preview flag). Keying the ask on something else, such as a `preview` @name prefix, would go against the brief's DECIDED line and match on content instead of a field. Never asking would undo objective 1.

So no product code or check changed this round. The suggested re-pin for whoever owns check:new-song-draft is one line: give `ANA` and `BEN` a passkey way at :276-277, which is how every real non-Preview account looks. Then case 6 still proves what it is about (drafts survive Sign out, none is stored for the signed-out player).

**Rule flips:** none (no re-pin made).

## Fix pass 3 (escalated retry, CI Deep verify FAIL at dfa7a5b: check:new-song-draft, check:sync-rating)

`/pstack:poteto-mode` could not be loaded: the Skill tool refuses it (disable-model-invocation). I worked the brief directly.

The CoS allowed one re-pin, treated as MAY-RE-PIN: scripts/check-new-song-draft.ts ~:584. Source: the escalated brief, `C:/Users/order/cooks/runs/My-Lead-Sheet_account-signout-handles-s2_20261213-215522/brief-system.md:48` ("CoS allows ONE re-pin (treat as MAY-RE-PIN)"), under the standing rule at :43 ("Re-pin only a MAY-RE-PIN check, only the assert your change forces, logged under Rule flips"). The fix pass 2 rule "no re-pins" applied before this note existed. No product code changed this round. The only change is that re-pin, logged under Rule flips with before and after.

- **Red first, on this head (26855bb), before any edit:** check:new-song-draft exit=1. Case 6 says "timed out waiting for signed out", and cases 7 and 8 fail as knock-ons. Log: `C:/Users/order/cooks/runs/My-Lead-Sheet_account-signout-handles-s2_20261213-215522/tool-logs/20261213-215557-344182-nsd-asis-red.log`.
- **The re-pin:** after the first Sign out tap, the check waits for step `sign-out`, taps the ask's Sign out, then keeps its existing wait for step `start`. Ana and Ben keep `ways: []`. That way case 6 now also proves that a mock account with no way back asks before it signs out.
- **check:sync-rating:** I did not touch it. The CoS says its red in the first CI run is the known CI shard flake (also seen in aie-feature-map and history-import-setlist), and it was green on the rerun.
- **Proof runs, after the paperwork was committed (c0b27e8):** `npm run build` exit=0. check:new-song-draft exit=0, 8 of 8 ok. check:account-signout-handles exit=0, 10 of 10 ok. package.json has no `lint` script (only `lint:report`), so there was no lint to run. The bite for the new wait: M1 (askSignOut never asks) turns check:new-song-draft red, exit=1, case 6 "timed out waiting for the Sign out? ask". src/ was restored, and git diff --quiet src/ is clean. The log paths are in the EVIDENCE rows marked fix pass 3.

## Fix pass 4 (laptop verify FAIL at 638dcac: GUARD tests, P1 state-machine)

Test-only, as the verify said: the product already did both things right, and the gap was that no case covered either failure path. No product code changed. The edits are two cases in scripts/check-account-signout-handles.ts (additions only, Prettier-formatted to match the file), M13 and M14 in mutate.mjs, and this paperwork.

- **Offline answer.** New case "no way back asks: answered with the server unreachable". It uses a Preview account, taps Sign out, then takes the tab offline (CDP `Network.emulateNetworkConditions`) and answers the ask. It asserts the words "Can't reach the server. Check your connection and try again.", that the step stays `sign-out`, and that `/api/me` back online is still the same account. After reconnect one tap goes to `start` and sends exactly one `/api/auth/sign-out` (timings cleared first, so a replayed offline try would show). It also asserts no page errors.
- **Signed-out refusal.** New case "prefill: a signed-out refusal". It signs in with a password, then ends the session from the page (POST `/api/auth/sign-out`, as Sign out everywhere on a second phone does), then taps Change password and Save password. It asserts step `start`, the words "You're signed out. Sign in again.", that the browser is signed out, and a blank "Your @name" box on the next Sign in with a password.
- **Red before the fix.** At 638dcac's code, nothing makes these cases red, because the product is right. The defect was the missing case, so red is shown the way the verify measured the gap. M13 is mutation A (`signedOutHere()` moved above `await api(path, {})`). It gives exit=1, and the only FAIL is the offline case ("the ask stays up to try again"). M14 is mutation B (line 299 reverted to `setAccount(null); setStep({ name: "start" })`). It gives exit=1, and the only FAIL is the refusal case ("the next person's @name box is blank, not Pat's @name"). Without these cases the verify saw both mutations stay 10 of 10 green. src/ was restored, and `git diff --quiet src/` is clean.
- **Flake, ruled by one rerun (rule 5).** The first run after Prettier had one FAIL, in the existing case "the ask fits": it timed out waiting for the `sign-out` step. The rerun was 12 of 12 ok. My guess (inferred, not measured): this is the verify's P3 nit at src/account.tsx:254, where the opening `/api/me` handler pulls the sheet back to `account`. I did not fix it, because it is outside this round's failing items.
- **Make it impossible:** done at the check level. The two cases now guard the order "server first, then forget the person here" and "a signed-out refusal forgets the @name". Structure was already one owner (`signedOutHere`), and a reorder inside `signOut` is not something a type can stop. FIX-PROOF.txt names the check.

| Failing item | Answer |
|---|---|
| GUARD tests: FAIL | FIXED in ed90525. check:account-signout-handles has one failure-case test for each path, red under M13 and M14, green 12 of 12 at the commit |
| P1 CLASS=state-machine, G1: the ask and the prefill have no failure-case test | FIXED in ed90525. Item 1 is "no way back asks: answered with the server unreachable" (bites under M13). Item 2 is "prefill: a signed-out refusal" (bites under M14) |

## Deep fix (laptop verify FAIL at 294a184: P2 stale-ui, P2 paperwork)

Root cause: the sheet's opening `/api/me` reply set the step to `account` with no look at the step the player had reached (src/account.tsx:254 at 294a184). The `accountSet` guard covers only an account this sheet sets, and the ask's `go({ name: "sign-out", path })` sets no account. So a tap on Sign out before a slow reply was undone when the reply landed. The fix is one line: the reply now moves the sheet only from `loading` (`setStep((current) => (current.name === "loading" ? { name: "account" } : current))`). That also stops a late reply from wiping the delete and set-password steps.

- **Sibling, the late 401 (:263).** With the ask up, a reply that comes back 401 ran `onAccount(null)` but left the step on `sign-out`, because the predicate moved only `loading` and `account` to `start`. Keep then went to `account` with no account, and that screen shows Checking… with nothing to wait for. The predicate now also moves `sign-out` to `start` on a 401. Measured: red at 294a184 product code and at 294a184 plus the :254 fix alone, green after.
- **Not changed: :251** (a `?google=new` return, `setStep(afterCreate(...))`). A loading-only guard there would skip the after-create nudge whenever the sheet opened on `account`. The ask cannot be reached there, because a new Google account has a way, so Sign out goes through `setAccount` and the `accountSet` guard. Another step on that path (Delete account opened before the reply) can still be overwritten. That was there before this PR, and it is outside this round's failing items.
- **The cases.** Both hold `/api/me` in the page (a `window.fetch` wrapper), so the race is certain, not timing-based. The verify's latency probe was 4 of 4 but depended on timing. "a tap before the sheet's slow opening /api/me reply keeps the ask up when the reply lands" asserts the step history is `["sign-out"]` after the reply lands, that the sheet still reads Sign out?, that no sign-out call was sent, and that Keep keeps the same account. "a slow opening /api/me that comes back signed out moves the ask to Sign in" ends the session while the reply is held, then asserts the `start` screen and that the ask is gone. Both assert no page errors.
- **Red, measured with the new check file over 294a184 product code** (only src/account.tsx checked out from 294a184, then restored). exit=1, and the only FAILs are the two new cases: actual `['sign-out','account']`, and "timed out waiting for the start screen". The other 12 cases are ok. The runner's proof of the last round failed because the check exited 0 at both heads. This run matches how the runner tests the old head: `Test-FixProof` in laptop-cycle.ps1 checks out the failed head (294a184), overlays the new head's changed `scripts/` and `package.json` files, and runs `npm run --silent check:account-signout-handles`, which builds the app from that tree's `src/`. So the runner should see exit 1 at 294a184 and exit 0 at the new head. The build cache cannot hand the 294a184 tree the fixed build: its key is the sha256 of every input file's bytes (`scripts/build-cache.ts` `keyOf`), so that tree builds its own `src/`. I did not run the runner itself.
- **Green ×3 at 1bd0184**, 14 of 14 ok each run. That includes all five cases that tap Sign out and wait `atStep("sign-out", 3000)`, and "the ask fits", which timed out once in fix pass 4. check:new-song-draft exit=0 (its Sign out taps through the ask). `npm run build` exit=0.
- **EDGE-CASES.** EC-219 (fix pass 4 lesson: the offline answer and the signed-out refusal survived mutation under a green check) and EC-220 (this round) are in reports/account-signout-handles/EDGE-CASES-row.md. `cooks\EDGE-CASES.md` is outside this worktree's write jail, so the rows live only in the branch file until the merge copies them.
- **Format.** Prettier passes on scripts/check-account-signout-handles.ts. src/account.tsx already fails Prettier at 294a184 (6 hunks). My :263 line added a seventh, so I wrapped it the way Prettier does, and the count is back to 6. That is a format change only, and the check is green after it (14 of 14 ok).
- **P3 nits left untouched**, as the brief says: the repo-root VERIFY.md from the 638dcac merge, and `shell: true` in mutate.mjs.

| Failing item | Answer |
|---|---|
| GUARD tests: FAIL | FIXED in ed90525 (fix pass 4). Both failure paths have a case, red under M13 and M14. Still green at 1bd0184, three runs |
| P1 item 1: the ask answered with the server down has no test | FIXED in ed90525. "no way back asks: answered with the server unreachable" bites under M13. ok ×3 at 1bd0184 |
| P1 item 2: the `signed-out` refusal clearing the @name has no test | FIXED in ed90525. "prefill: a signed-out refusal" bites under M14. ok ×3 at 1bd0184 |
| P2 CLASS=stale-ui: the opening `/api/me` reply takes the Sign out? ask away | FIXED in 1bd0184 (src/account.tsx :254, and the 401 sibling at :263). check:account-signout-handles: the two new cases are red over 294a184 product code and ok ×3 at 1bd0184 |
| P2 CLASS=paperwork: fix pass 4 added no EDGE-CASES row | FIXED in 1bd0184. EC-219 (fix pass 4) and EC-220 (this round) are in EDGE-CASES-row.md |

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| sign-out asks when it must | check:account-signout-handles "no way back asks" (both cases): ok ×3 at 93e87f0, FAIL on base 4dce155, bites under M1. "one tap" ok ×3 and bites under M2 | PASS | 20261213-200331-336063-final-green-1.log, 20261213-200405-336122-final-green-2.log, 20261213-200438-336209-final-green-3.log; base 20261213-194250-334982-red-base.log; 20261213-195834-335748-final-mutate.log |
| reserved refused | check:account-signout-handles "reserved" (4 cases): ok ×3 at 93e87f0, 3 FAIL on base 4dce155, bites under M4 to M8 | PASS | same three green logs; base 20261213-194250-334982-red-base.log; 20261213-195834-335748-final-mutate.log |
| prefill blank | check:account-signout-handles "prefill": ok ×3 at 93e87f0, FAIL on base 4dce155 ("not Pat's @name"), bites under M3 | PASS | same three green logs; base 20261213-194250-334982-red-base.log; 20261213-195834-335748-final-mutate.log |
| fix pass 1: reserved words shown | check:account-signout-handles "reserved: in the app": `.account-error` reads the handle-reserved words; bites under M9 | PASS | ok x3 at 8bd38e1: C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-self-fix1_20261213-201446/tool-logs/20261213-201955-337431-fix1-green-1.log, C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-self-fix1_20261213-201446/tool-logs/20261213-202034-337534-fix1-green-2.log, C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-self-fix1_20261213-201446/tool-logs/20261213-202109-337582-fix1-green-3.log; C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-self-fix1_20261213-201446/tool-logs/20261213-202204-337625-fix1-mutate.log (per-case lines in mutate-results-fix1.txt) |
| fix pass 1: admin2 suggested | same case, last assert; FAIL at 9ca2970 code ('admin' !== 'admin2'); bites under M10 | PASS | ok x3 at 8bd38e1 (green logs above); red C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-self-fix1_20261213-201446/tool-logs/20261213-201710-337181-red-head.log |
| fix pass 1: Delete account and Sign out everywhere call sites | "prefill: after Delete account" bites under M11; "one tap" (now with Sign out everywhere) bites under M12 | PASS | ok x3 at 8bd38e1 (green logs above); C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-self-fix1_20261213-201446/tool-logs/20261213-202204-337625-fix1-mutate.log (per-case lines in mutate-results-fix1.txt) |
| fix pass 2: CI Deep verify check:new-song-draft | REPIN-NEEDED check:new-song-draft:584 (1 tap, 1 check). Its mock account has `ways: []`, so Sign out now asks first, as the brief decided. The re-pin is outside the owned files and is not MAY-RE-PIN, so I stopped. No code changed. Resolved in fix pass 3 (next row). | superseded by fix pass 3 | C:/Users/order/cooks/runs/My-Lead-Sheet_account-signout-handles_20261213-212149/tool-logs/20261213-212237-341426-new-song-draft-head.log |
| fix pass 3: check:new-song-draft green with the CoS re-pin (rerun 20261213-220330-344428-nsd-asis-red.log also exit=0) | check:new-song-draft exit=1 at 26855bb before the edit (cases 6 to 8 FAIL); after the re-pin at :584 (step `sign-out`, then the ask's Sign out) gives exit=0, 8 of 8 ok, at c0b27e8 | PASS | red: C:/Users/order/cooks/runs/My-Lead-Sheet_account-signout-handles-s2_20261213-215522/tool-logs/20261213-215557-344182-nsd-asis-red.log; green: C:/Users/order/cooks/runs/My-Lead-Sheet_account-signout-handles-s2_20261213-215522/tool-logs/20261213-215832-344288-p3-nsd-green.log |
| fix pass 3: the re-pin bites | M1 in src/account.tsx (askSignOut never asks): check:new-song-draft exit=1, case 6 FAIL "timed out waiting for the Sign out? ask"; src/ restored | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_account-signout-handles-s2_20261213-215522/tool-logs/20261213-220115-344367-p3-nsd-mutate-M1.log |
| fix pass 3: build and the new check at the final head | `npm run build` exit=0; check:account-signout-handles exit=0, 10 of 10 ok, at c0b27e8 (no product code changed since dfa7a5b) | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_account-signout-handles-s2_20261213-215522/tool-logs/20261213-215823-344259-p3-build.log; C:/Users/order/cooks/runs/My-Lead-Sheet_account-signout-handles-s2_20261213-215522/tool-logs/20261213-215922-344318-p3-ash.log |
| fix pass 4: Sign out? answered offline | check:account-signout-handles "no way back asks: answered with the server unreachable": ok at head code; bites under M13 (exit=1, only this case FAIL) | PASS | green: C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix_20261213-234033/tool-logs/20261213-234255-1246-ash-head.log, C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix_20261213-234033/tool-logs/20261213-234822-501-ash-final-rerun.log; bite: C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix_20261213-234033/tool-logs/20261213-234412-1632-mutate.log (per-case lines in mutate-results-fix4.txt) |
| fix pass 4: signed-out refusal clears the @name | check:account-signout-handles "prefill: a signed-out refusal": ok at head code; bites under M14 (exit=1, only this case FAIL) | PASS | same green logs; bite: C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix_20261213-234033/tool-logs/20261213-234412-1632-mutate.log (mutate-results-fix4.txt) |
| fix pass 4: build and the check at the final text | `npm run build` exit=0; check:account-signout-handles exit=0, 12 of 12 ok after one rerun (first run: one FAIL in "the ask fits", a timeout waiting for `sign-out`) | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix_20261213-234033/tool-logs/20261213-234225-1409-build.log; flake: C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix_20261213-234033/tool-logs/20261213-234708-424-ash-final.log; rerun: C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix_20261213-234033/tool-logs/20261213-234822-501-ash-final-rerun.log |
| deep fix: the ask survives a slow opening /api/me | check:account-signout-handles "a tap before the sheet's slow opening /api/me reply": FAIL over 294a184 product code (`['sign-out','account']`), ok ×3 at 1bd0184 | PASS | red: C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix-deep_20261214-001514/tool-logs/20261214-003001-3222-ash-red-final-check-at-294a184.log (earlier red, this case only: C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix-deep_20261214-001514/tool-logs/20261214-001730-2634-ash-red-at-294a184.log); green: C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix-deep_20261214-001514/tool-logs/20261214-002437-2895-ash-green-1.log, C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix-deep_20261214-001514/tool-logs/20261214-002614-2960-ash-green-2.log, C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix-deep_20261214-001514/tool-logs/20261214-002737-3035-ash-green-3.log |
| deep fix: a late 401 closes the ask | check:account-signout-handles "a slow opening /api/me that comes back signed out": FAIL over 294a184 product code and with the :254 fix alone, ok ×3 at 1bd0184 | PASS | red: C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix-deep_20261214-001514/tool-logs/20261214-003001-3222-ash-red-final-check-at-294a184.log, C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix-deep_20261214-001514/tool-logs/20261214-002242-2827-ash-254fix-401red.log; green: same three logs |
| deep fix: covering checks and build at 1bd0184 | check:new-song-draft exit=0; `npm run build` exit=0 | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix-deep_20261214-001514/tool-logs/20261214-002857-3127-nsd.log; C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix-deep_20261214-001514/tool-logs/20261214-003156-3305-build.log |
| deep fix: Prettier wrap of :263, final text | `npx prettier --check` passes on the check file; account.tsx hunks match base (6); check:account-signout-handles exit=0, 14 of 14 ok after the wrap, ok x3 at e8675d7 | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix-deep_20261214-001514/tool-logs/20261214-003553-298-prettier-base.log; C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix-deep_20261214-001514/tool-logs/20261214-003659-405-ash-fmt.log; C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix-deep_20261214-001514/tool-logs/20261214-003948-1520-ash-final-2.log; C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix-deep_20261214-001514/tool-logs/20261214-004049-1603-ash-final-3.log |
| deep fix: the loading-only guard at :254 strands no other path | Read: the reply can land only on `loading` (no cached account; a bare Checking… screen with no buttons), on `account` (unchanged), or on a step the player tapped to. The effect runs once per mount: `onAccount` is a `useCallback` over a `[]`-deps `runBackup` in src/App.tsx:126, and `returned` is never set again. The checks that drive this sheet ran once each, one at a time: check:google exit=0 (covers the `?google=` returns), check:account exit=0. EC-219/EC-220 are still free in cooks\EDGE-CASES.md (grep found none) | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix-deep_20261214-001514/tool-logs/20261214-004408-3-google.log; C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-account-signout-handles-fix-deep_20261214-001514/tool-logs/20261214-004431-1771-account.log |
