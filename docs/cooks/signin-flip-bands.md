/pstack:poteto-mode

## HANDOFF
GOAL: The band and gig checks prove the walled app: a visitor with no account who opens a band, gig or setlist link sees the sign-in screen, nothing of the band, and lands where the link pointed after signing in. Tests only.
DECIDED: Opus high. Each owned check starts its Worker with `ACCOUNT_REQUIRED: "1"` in its own `startApi` call, so it is green whatever the harness default is. Every signed-out case listed under Rule flips gets one of three fates, written in REPORT per case: **wall** (the visitor sees the sign-in screen with no close button, nothing of the app behind it, the link kept and run once after sign-in); **stays** (an assert that is still true and still worth having, such as "the link joined no one" or "nothing of the band shows", is kept word for word); **retired** (the case's subject is a signed-out app screen that no longer exists; the case is deleted and REPORT names the `check:signin-wall` case that covers the replacement). Sign-ups go through `signUp` in `scripts/app-page.ts`, which already starts from an open sign-in screen. A returning phone (`returningPhone`) is only for pages with no Worker answer; on a page that talks to a Worker a signed-in start is `signUp` (a mark with no session reads 401 and shows the session-ended sheet). A check page starts as a brand-new phone (the harness seeds no library), so it shows the hold and then the wall. A case that seeds `leadSheetsLibraryV2` before its first load starts at "0": it shows the app until the `401` arrives, so wait for the wall there and never assert it at first paint (plan section 4.2, the launch table).
REJECTED: any product change; a skip flag or a "run only when not required" branch (convert or retire, never both modes in one case); weakening an assert that is still true; re-pinning anything outside the listed sites.
Ruled out: the songs, links and account checks (the other three signin-flip cooks); `scripts/app-page.ts` and `scripts/api-session.ts`; the product's signed-out screens, which stay in src/ until cook signin-screens-cleanup.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md sections 2 and 4.1; `node reports/signin-guest-plan-fable/measure-checks.mjs pins visitor` at your start head; Terry decision 1, Dec 15 2026.
NEEDS TERRY: none.
Context budget: 250K, reason: 10 check files, several over 500 lines, each run three times.
Changes: none in the product. Ten checks run against a Worker that requires accounts; their signed-out cases are converted or retired.

## Owned files
scripts/check-bands.ts, scripts/check-band-dead-ends.ts, scripts/check-gig-plan.ts, scripts/check-gig-plan-record.ts, scripts/check-gig-check-in.ts, scripts/check-phone-layout.ts, scripts/check-ux-band-page.ts, scripts/check-ux-plan-gig-route.ts, scripts/check-e2e-walks.ts, scripts/check-setlist-code.ts. No package.json line.

## Rule flips
Lines at 106e0cd (session-end-keep-data flips check-setlist-code 503-511 first; re-read it). Fate in brackets is the plan's proposal; the cook confirms each by running it.
- check-bands.ts 210-218: :210 `openMenu()` is `["Sign in"]` "signed out, Settings has no Bands" [retired: no Settings without an account]; :217 "a signed-out visitor can close the sign-in screen a band link opened" and :218 "back in the app, still signed out" [wall: the screen cannot be closed; the band link joins once after sign-in].
- check-band-dead-ends.ts 307-333: the :326 wait on `.bands-tab-note` "Sign in to see your bands." and the :327 title "no preview: the band link asks to sign in, never trapped" [wall]. Its Preview lines (:16, :85, :308-311) are not yours to change.
- check-gig-plan.ts 385-431: :413 wait for the sign-in screen, :416 "can close the sign-in screen the gig link opened", :417 "still signed out" [wall; the lineup asserts around them stay].
- check-gig-plan-record.ts 686-701: :693 "the app does not show Sam signed out" [stays; run it, flip only if red]. Its shim at :565 answers `account: null` and is session-end-keep-data's pin.
- check-gig-check-in.ts 1068-1108: the :1101 wait "the sign-in path for a signed-out visitor" [stays or wall]; K24 at :1242 signs out on a shared phone: after Sign out the next player signs in from the wall [setup only].
- check-phone-layout.ts 128-176 "signed out, the Bands tab shows Sign in at least 44px tall, not a New band sheet" [retired; the 44 px sign-in control is measured by check:signin-wall "screens"].
- check-ux-band-page.ts 171-190 "signed out, the Bands tab shows Sign in and nothing is trapped" (:174 wait) [wall].
- check-ux-plan-gig-route.ts 177-199 "signed out, the Plan gig route shows Sign in and closing it leaves nothing on screen" (:179 wait) [wall].
- check-e2e-walks.ts: :43 `SIGN_IN_TO_BANDS`; walk 1 at 163-187 (:181 "the sheet closes: not trapped"); walk 5 at 489-536 (:495 "not trapped", :496 "still signed out", :501-514 the band page signed out, :506 "nothing of the band shows to a signed-out visitor" [stays], :516 "the link joined no one while signed out" [stays]); its sheet-close helper lines :25, :266, :495, :501, :510.
- check-setlist-code.ts: the header comment :30; 244-260 (:248 wait on "Sign in to see your bands."); 503-523 "a signed-out visitor who opens a setlist link can sign in or close the sheet and keep using the app" [wall]; its sheet-close lines :203-204, :303, :334, :341, :390, :402, :437, :443, :500, :503, :511, :521, :540 close other sheets and should not change.
Also grep each of the ten for its storage keys and cookie clears before finishing: `leadSheetsSignedIn` (check-bands, check-gig-plan, check-gig-plan-record, check-setlist-code read or clear it), `Network.setCookie` (check-gig-plan-record :499, :585), `clearBrowserCookies`. A wait on the mark being null after a sign-out still holds; a step that then uses the app signed out is a flip. Anything red outside these files: `REPIN-NEEDED <check>:<line> <reason>` and stop.

## Required test cases
- Each of the ten is green 3 runs with `ACCOUNT_REQUIRED` "1" on its Worker.
- A table in REPORT: every listed case, its fate, the old title, the new title, and for a retired case the `check:signin-wall` case that covers it. Case counts before and after per file.
- Each converted case is red on a product build with the wall switched off (run the check once with its Worker's var removed and show the case that fails by name).
### Tests the reviewer will expect
- Every assert marked "stays" is byte-identical to before (`git diff` shows no change on that line).
- Settle before taps and reads; no fixed sleeps added.
- `check:gig-plan` and `check:bands` drive sign-in sheets: one rerun before a red run is called real.
- UI: converted cases keep the widths the old cases ran at (360/390/768/1024/1280 px where they had them), light and dark; no screen code changes.

## Evidence checklist
| Objective | One proof |
|---|---|
| ten checks green in required mode | `q -l <check> -- npm run check:<name>` x3 each |
| every signed-out case has a written fate | the fate table in REPORT, one row per case listed above |
| converted cases bite | the off-switch run: each converted case red by name |
| still-true asserts untouched | `git diff` line list for the "stays" asserts: empty |
| product untouched | name-only diff lists only scripts/ and reports/ |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/signin-flip-bands worktree off origin/mls-int-20261113, after signin-wall has merged. Before starting, read context/INDEX.md (your laptop's cooks\context\INDEX.md, read only) and open only what this job needs. Never push, deploy, run wrangler, or touch Live, main, Brian's repo or Cloudflare Access. No secrets. No edit under src/, worker/ or functions/. If a converted case shows the wall misbehaving (it can be closed, something of the band shows behind it, a link is lost), that is a product bug: write it in REPORT with the case and stop; do not bend the case to fit. Any red check outside your ten: `REPIN-NEEDED <check>:<line> <reason>` and stop. Named checks only, through `q`. Report: reports/signin-flip-bands/REPORT.md.
