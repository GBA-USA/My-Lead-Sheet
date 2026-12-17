## Deploy order (for Terry)

The Worker in this branch goes live before the phone build, or with it. If the phone build goes first, a brand-new phone gets a reply with no `accountRequired` field and is walled (the sign-in screen with no close) even though the setting is off (docs/PLAN-signin-guest.md 8.2). A phone already in use is safe either way. `ACCOUNT_REQUIRED` stays empty in the test and production blocks of worker/wrangler.jsonc. Turning it on is cook signin-wall-on and needs your separate go; deploys stay yours.

## HANDOFF

GOAL: On a server that requires accounts, a phone with no account and no guest pass sees the sign-in screen (sign in or create an account) and cannot close it; a phone that signed in before still opens from the phone with no signal. The rule ships turned off. (Brief: docs/cooks/signin-wall.md at 7a6ffe6; file last changed at 76ae388.)
DECIDED: As the brief. Q9 (Terry, card t1962s8884, Dec 16 2026): ship OFF. No "signed out" notice on the wall, no wall a guest invite or live guest pass can hit, no extra launch request, `usePreviewEntry` untouched, no data cleared or hidden.
STATUS: REPIN-NEEDED resolved by CoS (Dec 17 2026): both items are setup-only flips under the launch table (see Rule flips). Original stop note: STOPPED at REPIN-NEEDED (brief Rules, step 6). The build is done and check:signin-wall is 20 of 20 green three runs in a row, but two also-run checks outside the Rule flips list turn red, and both are green on the base. Bite proof was not run (prepared, see below). CoS decides the next step.
Base: origin/mls-int-20261113 at dbe00f89f952f9888d99885d8b340f394e44c996. Branch: claude/sharp-carson-r9zjwi (this session can push only to its claude/* branch; CoS to push it on as cook/signin-wall).

## STOP: REPIN-NEEDED (2 checks)

- `REPIN-NEEDED check:session-end:690 launch("signal-no-mark", { ended: "1" }, { dead: "all" })` seeds only the session-ended key (no mark, no library, no stored answer) with every /api/ request dead. Under the brief's rule that is an empty phone with no reply: it writes "1", holds, then shows the wall, so the case's launch helper times out waiting for the library ("signal drops: timed out waiting for the library at ?launch=15"). The fix the brief would allow for a flip site is setup only: seed `leadSheetsAccountRequired` "0" (or a library) in that launch's seed. check:session-end is listed as "green, untouched", so I did not edit it. Green on dbe00f8 (logs/check-session-end-on-base.log, 11 of 11); red here (logs/check-session-end.log, 10 of 11).
- `REPIN-NEEDED check:metronome-start:833 phone.seedLibrary()` in launch 2 (`phoneSite("check-metronome-start-locked", [])`, no apiBase, so a static site where `/api/me` answers 404) waits 15 s for `.shell-header` on a fresh profile. A fresh check page is an empty phone; a 404 carries no field; so it is held and walled, as the launch table's "Empty / a reply with no field" row says (docs/PLAN-signin-guest.md 4.2: "On a static site it has no Worker to answer, so it is walled"). The script throws, so cases A4 and A5 never run and the exit code is 1; G1 (App.tsx net-zero) and every case before launch 2 pass. Setup-only fix: seed "0" (or the library) before the first load of that site. Green on dbe00f8 (logs/check-metronome-start-on-base.log, 24 ok); red here (logs/check-metronome-start.log).

Both are the "check page is a brand-new phone" effect the brief and CoS note 4 warned about. Neither is in the Rule flips list. I made no edit outside Owned files.

Not mine: check:gig-plan-record exits 1 at the same place on dbe00f8 and here ("timed out waiting for the end of Create account", check-gig-plan-record.ts:851 via `boxCases` sign-up); run twice here and once on base (logs/check-gig-plan-record.log, -rerun.log, -on-base.log). Its flip sites (:565, :693) were therefore not reached, and I did not touch them.

## What changed

| File | Change |
|---|---|
| worker/index.ts | `Env.ACCOUNT_REQUIRED?: string`, described. |
| worker/wrangler.jsonc | `"ACCOUNT_REQUIRED": ""` in env.test and env.production vars. |
| worker/directory-account.ts | `accountRequired(env)` ("1" only). `GET /api/auth/config` adds `accountRequired: true\|false`. `GET /api/me` catches the `signed-out` refusal from `signedIn` and rethrows it with `{ accountRequired }` as `Refused` detail, so the 401 body carries it (directory-http.ts and refused.ts untouched). 568 lines, under the 600 cap. |
| worker/README.md | The var row (with the deploy-order note) and the config answer. |
| src/sign-in-methods.ts | `ApiError` gains a 4th field `accountRequired?: boolean`, filled by `api()` from a refusal body only when it is a boolean. `AuthConfig.accountRequired?: boolean`. |
| src/data-kinds.ts | `ACCOUNT_REQUIRED_KEY = "leadSheetsAccountRequired"` and its privacy-page entry (no apostrophe). |
| src/account.tsx | As the file loads (before App's first `loadLibrary`): read the key; if none, write "0" when `LIBRARY_KEY` or `OLD_LIBRARY_KEY` is on the phone, else "1" (a page with no storage counts as empty). Guarded like `signedInMark`. `keepAnswer(field)` writes only a boolean field; no field or no reply leave it. `useAccount` returns `required` (a small external store) and `waiting` (true from launch for a no-mark phone at "1" until the no-mark probe settles or is cut at 5 s). The no-mark probe's 401 and the mark launch check's 401 write the field. `AccountSheet`: `locked` may be `"wall"`: no ✕ (as locked), no Sign out button (that stays `locked === true`, session-end-keep-data's), no signed-out words; its own `GET /api/auth/config` and `GET /api/me` 401 write the answer; with no answer from the config request on the wall it shows `MESSAGES.offline` and Try again, which asks for the config again. The privacy link gets a 44 px hit box (inline min-height; account.css is not owned). No new bare browser globals. |
| src/App.tsx | `walled = owner === null && required && guest.me === null && guestPass === null && invite is not a guest pass`. While walled the App renders only the hold (`Checking…`, the Bands tab hold's markup) or the sheet in `"wall"` mode, so nothing of the app is on the page. Escape and the backdrop do nothing while walled. The sheet JSX moved into a `sheet` const. 455 lines (base 459), longest line under 372. |
| scripts/check-signin-wall.ts (new), package.json (one line) | 20 named cases, below. |
| scripts/check-session-probe.ts | Rule flip, below. |

A band or friend link on a walled phone shows its invite line on the wall and runs once after sign-up (`useInvite` and the invite effect are unchanged: the effect opens the sheet as before, so after Create the sheet stays to the nudge, then closes itself and the link runs). Sign out from the account sheet returns to the wall when "1" is stored. With no invite, a sign-in from the wall closes the sheet with the account (as the session-ended sheet does).

## Rule flips

| Site (at dbe00f8) | Change |
|---|---|
| scripts/check-session-probe.ts `pageMock` (after the Hold tip restore, ~:89) | The page-open helper also seeds `leadSheetsAccountRequired` "0" before the first load. Every case name and assert unchanged; :76 still counts exactly one `GET /api/me`. check:session-probe 11 of 11. |
| scripts/check-session-end.ts:690 (launch "signal-no-mark"; applied by CoS after REPIN-NEEDED) | The launch seed also sets `leadSheetsAccountRequired` "0" (a phone whose server said accounts are not required). The case is about a session-ended key with no mark being dropped while every /api/ call is dead; under the new rule an empty phone with no reply is walled (launch table row "Empty / no reply"), so without the seed the launch helper times out. Case name and every assert unchanged. check:session-end 11 of 11. |
| scripts/check-metronome-start.ts:830-833 (launch 2, static site, before `seedLibrary`; applied by CoS after REPIN-NEEDED) | A new-document script seeds `leadSheetsAccountRequired` "0" when it is absent, before the first load. The static site's `/api/me` answers 404 with no field, so a fresh profile is an empty phone with a reply with no field and is walled (launch table row "Empty / a reply with no field"); A4 and A5 never ran. Case names and asserts unchanged; G1 still compares App.tsx with the merge-base. check:metronome-start passed. |

Conditional sites: check:session-recover (12 of 12), check:save-model (green), check:ux-preview-entry (green) stayed green untouched. check:gig-plan-record is red on the base before reaching its flip sites (above).

## Red first, then green

- Red on dbe00f8 (commit 3b6c18f, logs/red-on-base.log): 17 of 20 FAIL by name. The three that passed on the old code: "guest invite", "guest pass" and "one request" (guard cases). "off" failed on base only because the base-build archive missed files; that and the session-ended no-signal step were test fixes made before the code (both in b9a0d48).
- Green: logs/green-1.log, green-2.log, green-3.log, each 20 of 20, exit 0 (~136 s each). After those runs the only check edit was the `SIGNIN_WALL_CASE` filter accepting `a|b` (no effect on a full run).

Guard mutations (named, not run, as the run stopped): "off" — the wall ignores the stored answer (`required` → `required || true` in `walled`); "one request" — the no-mark probe also sends `GET /api/auth/config`; "guest pass" — drop `guest.me === null` from `walled`; "guest invite" — drop the guest-invite term from `walled`.

## Bite proof

Run by CoS on Dec 17 2026 after the re-pins (0d793ca), with `python3 reports/signin-wall/bite-run.py` under the auth flock; the worktree was clean after every revert. Log: reports/signin-wall/logs/bite-proof.log.

- 22 of 22 mutations turn their check:signin-wall cases red (exit 1), including the brief's named ones: M1 Escape closes the walled sheet, M2 write "1" whatever the phone holds ("in use, off"), M3a the first-launch read after the first `loadLibrary` and M3b the answer worked out at every launch ("second launch"), and the guard mutations M4 ("one request"), M5 ("off"), M6a/M6b ("guest pass", "guest invite").
- M1 as first written only added an `escaped` state that nothing set, so it changed no behaviour and the case stayed green. CoS rewrote it so Escape (the sheet's onClose) really sets it and the wall goes away; with that, "new phone" fails at "360 px, after Escape: the sign-in sheet is open". The fixed M1 is in bite-mutations.py.

## Also run (exit codes; logs/summary.tsv)

| Check | Exit | Note |
|---|---|---|
| build | 0 | |
| check:session-probe | 0 | 11 of 11, with the flip |
| check:session-end | **1** | REPIN-NEEDED above; "bare host" ok |
| check:session-recover | 0 | 12 of 12 |
| check:account | 0 | under `flock /tmp/mls-auth-checks.lock` |
| check:password | 0 | under the flock |
| check:google | 0 | under the flock |
| check:ux-preview-entry | 0 | |
| check:guest-no-account | 0 | |
| check:privacy | 0 | the new key is on the privacy page |
| check:portable | 0 | |
| check:metronome-start | **1** | REPIN-NEEDED above; G1 (App.tsx net-zero) ok |
| check:one-copy | 0 | directory-account.ts 568 lines |
| check:session-security | 0 | |
| check:save-model | 0 | conditional flip site, untouched |
| check:gig-plan-record | 1 | red on dbe00f8 too, same line |
| check:teach | 0 | fake-dom App mount with the new module-load read |
| check:check-names | 0 | |

Proxy variables unset for every run. Storage keys grepped in every check: `leadSheetsAccountRequired` in 2 (session-probe, signin-wall), `leadSheetsPendingInvite` in 5, `leadSheetsSignedIn` in 52. Visitor pins (`measure-checks.mjs pins visitor`, 20 checks) were listed but not run past the also-run list, since the cook stopped; checks among them that open a static site on a fresh profile are expected to hit the same wall.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| new phone, required: wall, cannot close | check:signin-wall "new phone" | PASS | reports/signin-wall/logs/green-1.log |
| first open needs a signal, says so | check:signin-wall "no signal" | PASS | reports/signin-wall/logs/green-1.log |
| after sign-in the app opens offline | check:signin-wall "offline after sign-in" | PASS | reports/signin-wall/logs/green-1.log |
| links kept through sign-in | check:signin-wall "link kept" | PASS | reports/signin-wall/logs/green-1.log |
| guests are never walled | check:signin-wall "guest invite" and "guest pass" | PASS (guards) | reports/signin-wall/logs/green-1.log |
| not required: nothing changes for a phone at "0" | check:signin-wall "off" (page text equal to the base build on three routes) | PASS (guard) | reports/signin-wall/logs/green-1.log |
| a phone already in use is never walled or held while the setting is off | check:signin-wall "in use, off" | PASS | reports/signin-wall/logs/green-1.log |
| a brand-new phone with no answer is walled, and opens at the next `false` | check:signin-wall "no answer" | PASS | reports/signin-wall/logs/green-1.log |
| the first-launch answer is written once, before the library | check:signin-wall "second launch" | PASS | reports/signin-wall/logs/green-1.log |
| every phone and answer matches the launch table | check:signin-wall "launch table" (16 rows) | PASS | reports/signin-wall/logs/green-1.log |
| no added launch request | check:signin-wall "one request"; check:session-probe :76 | PASS (guard) | reports/signin-wall/logs/green-1.log, check-session-probe.log |
| session-ended path unchanged | check:session-end green (one setup-only re-pin at :690, see Rule flips) | PASS | reports/signin-wall/logs/check-session-end.log |
| screens fit, 44 px, light and dark | check:signin-wall "screens" | PASS | reports/signin-wall/logs/green-1.log |
| new key on the privacy page | check:privacy | PASS | reports/signin-wall/logs/check-privacy.log |
| App.tsx net-zero | check:metronome-start G1 | PASS (G1 ok; check:metronome-start passes after the launch 2 setup re-pin) | reports/signin-wall/logs/check-metronome-start.log |
