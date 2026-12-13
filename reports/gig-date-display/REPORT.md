## HANDOFF
GOAL: The gig form steers away from past dates, the next-gig card (shownDate) names the year when it is not this year and does not keep a passed gig as Next, and the gig page stops contradicting itself about setlists.
DECIDED: Opus high (gig-plan area failed a check on Dec 11-12, so the hard gate forces Opus). CLIENT ONLY. The Worker keeps accepting any valid date.
REJECTED: a Worker refusal of past dates: about 20 checks plan gigs on fixed dates (check-gig-plan-record uses 2026-11-20) and would all go red; changing gigLine at all (its text is pinned and it reads the day from the date itself, gig-plan-model.ts:66); the "new gig id each visit" half of D32 (left for a later cook).
Ruled out: worker/room-gig.ts (cook gig-end-first-open owns it); src/gig-view.tsx.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET2 D9 (M#7), D32 (C P2-8), re-read at your start head: src/gig-plan.tsx:170 (date input has no min); src/gig-plan-model.ts:68-79 gigLine and src/next-gig-card.tsx:11-14 nextGig (soonest planned wins, passed or not); src/plan-gig.tsx:38 NO_BAND_SETLIST shown beside a Mine list (:184).
NEEDS TERRY: none. Default when every planned gig has passed: the card shows the latest one with a "Date passed" label and today's buttons; no new End control (gig-end-first-open owns who may end).
Decisions locked (planning grill): none needed (Terry go, Dec 13 1:01 AM ET, pt1718u).
Context budget: 200K
Changes: date input gains min = today (phone's local day) as a picker hint only: the form gets noValidate so a past date still sends (the Worker accepts any valid date; check-gig-plan.ts:237,266, check-gig-plan-record.ts:298,404,468,493,533 and check-e2e-walks.ts:46,439 send fixed 2026 dates through this form); a date before today shows "That day has passed." under the field; shownDate (gig-plan.tsx:44, the Next gig card prints it, next-gig-card.tsx:70) adds the year only when it is not the current year; gigLine is unchanged; nextGig takes an injected today and skips planned gigs dated before it; selectors kept.

---

# gig-date-display report

Branch `cook/gig-date-display` off `origin/mls-int-20261113` (merge base 2a4f8e8). Laptop cook (Windows). Not pushed, nothing deployed, no wrangler.

`/pstack:poteto-mode` could not be loaded: the Skill tool refuses it ("disable-model-invocation ... reserved for explicit user invocation"). I worked the brief without it.

## What the player sees

- **Plan gig form:** the Date picker opens at today (this phone's own day, `min` = `todayOf(now)`). Picking or typing a day before today shows "That day has passed." right under the field (`aria-describedby` points at it). Send to band still sends it: the form is `noValidate`, so `min` is only a picker hint and the Worker still takes any valid date.
- **Next gig card:** a planned gig dated before today is no longer Next when a gig today or later exists. When every planned gig has passed, the card shows the latest one with "Date passed" and the same buttons as before (Start gig / Plan gig for an admin, Open gig for a lineup member). No new End control. A live gig always wins and is never marked passed.
- **Year:** the card's date names the year only when it is not this phone's current year: "Sat, Jan 9, 2027" seen in 2026, "Wed, Dec 30, 2026" seen on Jan 1 2027, "Sat, Dec 19" seen in 2026. `gigLine` is unchanged (its pins are byte-identical in three time zones).
- **Plan gig screen with no band setlist:** while Mine lists one of this account's own setlists, the screen no longer also says "No setlist in this band yet. Share a setlist first.", and Go to Setlists stays under it (fix round). With Mine empty, that exact line and Go to Setlists stay (check:ux-plan-gig-route 248-259 green, unedited).

## Files (only the owned ones)

| File | Change |
|---|---|
| src/gig-plan-model.ts | new `todayOf(now)`: the phone's local `YYYY-MM-DD` (local getters, never `toISOString`). `gigLine` untouched. |
| src/gig-plan.tsx | `shownDate(date, now = new Date())` adds `year: "numeric"` only for another year; `GigPlanForm` takes `today` (default `todayOf(new Date())`), sets `min={today}`, `noValidate`, and shows `PASSED_DAY` under Date for a well-formed day `< today`. |
| src/next-gig-card.tsx | `nextGig(gigs, today)`: live, else the soonest planned with `date >= today`, else the latest planned. `NextGigCard` takes `now` (default `new Date()`), prints `shownDate(gig.date, now)` and "Date passed" for a planned gig dated before today. |
| src/plan-gig.tsx | `useShowsMine(screen)` reads whether the Setlist step shows `[data-group="mine"]` (a MutationObserver on the screen). When the band has no setlist, Go to Setlists always shows, and NO_BAND_SETLIST shows only while Mine is not shown (fix round: bab3ae1 hid the button too, see "Fix round 1"). |
| scripts/check-gig-date-display.ts | new, 16 named cases (8 pure with an injected clock, 8 in headless Edge with the page clock and zone fixed; the 16th, "go to setlists beside mine", is the fix round's). |
| package.json | one line: `check:gig-date-display`. |
| reports/gig-date-display/ | this report, FIX-PROOF.txt (fix round) and EDGE-CASES-row.md (EC-159 and EC-157, ready to paste). |

`git diff --stat origin/mls-int-20261113...HEAD` lists exactly those files (see the end of the transcript and the Evidence table).

**Why plan-gig reads the DOM for Mine:** the Mine list is computed inside `GigSetlistPick` (src/gig-setlist-pick.tsx, not owned) from `setlistGroups(...)` plus the private `leftSetlistIds()`. Computing it again in plan-gig would need a copy of `leftSetlistIds`, which check:one-copy and the CLAUDE.md rules forbid. Reading what the step actually shows can never disagree with it. PlanGig's only component return (`plan-gig.tsx:243`) always renders the observed `<section>`, so the observer is always attached; a `setMine` with the same value bails out, so there is no render loop. A later cook that owns gig-setlist-pick.tsx could lift `mine.length` into an `onMine` prop instead.

**Clock:** nothing new reads the real date in a decision a test can't inject. `todayOf`, `shownDate`, `nextGig` and both components take `now` / `today`; only the component defaults call `new Date()`. The check's pure part passes fixed `now` values and switches `process.env.TZ`; the browser part fixes `Date` at 2026-12-31T10:30Z and the zone at Pacific/Kiritimati (UTC+14, so the phone's day is 2027-01-01 while UTC is still Dec 31). Mutation M17 (the card reading `new Date()` instead of `now`) turns the rollover case red, so a real-clock read cannot hide behind today happening to be Dec 13 2026.

## Commits

| Commit | What |
|---|---|
| 2bebf65 | Commit 1: the new check + its package.json line, red by name on 2a4f8e8 |
| b2001da | check: count only the card's own buttons, not the band status faces under it |
| b94e07e | the fix (the four src files) |
| 6ffacee | check: lint-clean (no `any`, no unused `_id`), Prettier-formatted, cases unchanged |
| 2990abc | check: "no page errors" keeps the errors logged before the Mine reload (found by mutation M15: a thrown error on the band page went unseen because the reload starts a new `window.__errors`) |
| 52b5df2, bab3ae1 | report and EC-157 row |
| 0b2939a | fix round: plan-gig keeps Go to Setlists beside Mine (check:tab-retire), new case "go to setlists beside mine", FIX-PROOF.txt, EC-159 row |

## Red by name on the base, green 3 runs at HEAD

Base = 2a4f8e8 (= origin/mls-int-20261113) in a scratch worktree under %TEMP%, with only the final check file and its package.json line copied in.

- Base, final check (2990abc's copy): **12 of 15 FAIL by name**: `q: [base-red-final2] exit=1`, last line `check:gig-date-display: 12 failed`, log `C:/Users/order/cooks/runs/My-Lead-Sheet_gig-date-display_20261213-060500/tool-logs/20261213-063457-276825-base-red-final2.log` (an identical earlier run: `20261213-063131-276146-base-red-final.log`). The first FAIL line of the loop prints the failing seed: `seed 20261213 (SEED=20261213 reruns it first): today 2028-02-28, ...`.
- Base, first check copy (b2001da): the same 12 FAIL, log `.../tool-logs/20261213-061042-273974-base-red.log`.
- Green at base on purpose (guards, not new behaviour): gigLine pins, an existing past gig still opens and edits, no page errors. Each guard has its own mutation below that turns it red.
- HEAD 2990abc: `final-green1/2/3` all `exit=0` (logs `20261213-063234-276298-final-green1.log`, `20261213-063255-276329-final-green2.log`, `20261213-063318-276398-final-green3.log`). Before the two check-only commits: `gdd-run1/2/3` exit=0 (`20261213-060634-273712`, `-060702-273745`, `-060722-273781`).

## Briefed checks (all through `q`, all at HEAD src = b94e07e, unchanged since)

| Check | q exit | Log (tool-logs/) |
|---|---|---|
| npm run build | 0 | 20261213-060619-273654-build.log |
| check:gig-date-display | 0 (×3, final check) | 20261213-063234-276298-final-green1.log, -063255-276329-final-green2.log, -063318-276398-final-green3.log |
| check:band-status | 0 | 20261213-060747-273812-band-status.log |
| check:gig-plan-record | 0 | 20261213-060801-273844-gig-plan-record.log |
| check:gig-plan | 0 | 20261213-060921-273884-gig-plan.log |
| check:ux-plan-gig-route | 0 (unedited) | 20261213-060944-273916-ux-plan-gig-route.log |
| WATCH check:ux-band-page | 0 | 20261213-061718-274835-ux-band-page.log |
| WATCH check:ux-gig-view | 0 | 20261213-061811-274969-ux-gig-view.log |
| WATCH check:gig-songs | 0 | 20261213-061953-275206-gig-songs.log |
| WATCH check:import-setlist | 0 | 20261213-062019-275289-import-setlist.log |
| WATCH check:settings-panel | 0 | 20261213-062510-275443-settings-panel.log |

Not run: WATCH check:e2e-walks and check:ux-theme-sweep (long Chrome walks; not in the goal's list). They send fixed 2026 dates through this form; `noValidate` keeps those sends working (the "past date still sends" case proves a past date sends from the real form). CI Deep verify on Linux is the gate for them.

Rule flips: none. No check other than the new one was edited. REPIN-NEEDED: none in the first round; the fix round adds one for check:guest (see Fix round 1).

## Bite proof (17 mutations, each run of the final check in a scratch HEAD worktree)

Scripts: `C:/Users/order/cooks/reports/gig-date-display/proof/mutate.mjs` (exact single-line replacements) and `run-mutations.sh`; full result list `proof/mutations-final.txt`. Logs: `tool-logs/<stamp>-mut-M<n>.log`.

| # | Mutation (file) | Cases turned red, by name | Log |
|---|---|---|---|
| M1 | drop `min={today}` (gig-plan.tsx) | "picker min" (pure); "picker min" in the app | 20261213-063121-276118-mut-M1.log |
| M2 | drop `noValidate` (gig-plan.tsx) | "picker min" (pure); "picker min" in the app; a past date typed in the form still sends | 20261213-063144-276199-mut-M2.log |
| M3 | `nextGig` back to the old "soonest planned" `planned[0]` (next-gig-card.tsx) | "nextGig" loop; a future gig shows as Next; only passed gigs (pure); Dec 31 to Jan 1 rollover; only passed gigs (app); a gig still ahead takes Next | 20261213-063219-276258-mut-M3.log |
| M4 | `date >= today` -> `date > today` | "nextGig" loop; a future gig shows as Next ("a gig dated today is still Next") | 20261213-063308-276371-mut-M4.log |
| M5 | all-passed fallback `planned.at(-1)` -> `planned[0]` | "nextGig" loop; only passed gigs (pure); only passed gigs (app) | 20261213-063330-276445-mut-M5.log |
| M6 | no "Date passed" label | only passed gigs (pure); only passed gigs (app) | 20261213-063408-276619-mut-M6.log |
| M7 | `shownDate` never names a year (gig-plan.tsx) | next year's date shows the year; Dec 31 to Jan 1 rollover; only passed gigs (app, "names 2026") | 20261213-063431-276674-mut-M7.log |
| M8 | `shownDate` always names the year | next year's date ... this year's does not; Dec 31 to Jan 1 rollover; a gig still ahead ... names no year | 20261213-063453-276780-mut-M8.log |
| M9 | `todayOf` uses `getUTCDate` (gig-plan-model.ts) | Dec 31 to Jan 1 rollover (UTC-12); "picker min" in the app (UTC+14); a past date typed ...; a gig still ahead takes Next | 20261213-063522-276908-mut-M9.log |
| M10 | no passed-day note | a day before today shows the passed-day note; a past date typed ... and the passed-day note shows | 20261213-063558-276983-mut-M10.log |
| M11 | note on `date <= today` | a day before today shows the note ("today: no note"); a past date typed ... | 20261213-063626-277092-mut-M11.log |
| M12 | NO_BAND_SETLIST shown whenever the band has no setlist (plan-gig.tsx, the old rule) | "mine and no setlist" | 20261213-063655-277173-mut-M12.log |
| M13 | `gigLine` reads the day at local midnight, not `Z` (guard) | gigLine output is byte-identical for every existing pin (Etc/GMT-14) | 20261213-063713-277240-mut-M13.log |
| M14 | a passed gig's card locks Edit songs (guard) | an existing past gig still opens and edits | 20261213-063735-277359-mut-M14.log |
| M15 | the next-gig card throws once in the browser (guard) | no page errors (red only since 2990abc; on 6ffacee it survived, see Commits) | 20261213-063811-277449-mut-M15.log |
| M16 | the form's default `today` is "" (no picker min in the app) | "picker min" in the app; a past date typed ... | 20261213-063833-277549-mut-M16.log |
| M17 | the card reads `new Date()` instead of the injected `now` | Dec 31 to Jan 1 rollover (Etc/GMT+12, at midnight) | 20261213-063858-277625-mut-M17.log |

Every one of the 15 cases is turned red by at least one mutation (including the three guards: M13, M14, M15).

## All screens

`SHOTS=C:/Users/order/cooks/reports/gig-date-display/shots` on run 1 kept 30 screens: three targets (`passed-note` on the Plan gig form, `next-gig-passed` on the band page, `mine-no-band-setlist` on Plan gig) × 360, 390, 768, 1024 (Fold unfolded), 1280 px × day and stage (`html[data-theme]`). At every one the check asserts the target is on screen, inside the page, there is no sideways scroll, and its words are not the page's colour. I looked at 360 day (Date passed + "Wed, Dec 30, 2026" + Start gig / Plan gig), 1280 stage (the passed-day note under Date) and 768 stage (Mine / Porch set, no "No setlist in this band yet"); all read right. No CSS was added: the two new lines reuse `account-note` (theme tokens only).

## Lint

package.json has no `lint` script (`npm run lint` -> `Missing script: "lint"`, log `20261213-061314-274101-lint.log`). `lint:report` (watch-only, always exits 0, `scripts/lint-report.mjs:1-7`) reported `lint: 3 errors, 8 warnings; format: 5 files differ` at b94e07e (log `20261213-061316-274133-lint-report.log`); the final rerun is below. The branch's own findings were the two check-file errors and its format; both fixed (ESLint and `prettier --check` clean on the check). Final rerun after the report commit: `summary: lint: 1 errors, 8 warnings; format: 4 files differ` (log `tool-logs/*-lint-report-final.log`, detail in `.verify-logs/lint.log`). Everything left is on the base, same count per file:

| File | ESLint base -> head | Prettier diff lines base -> head |
|---|---|---|
| src/gig-plan.tsx | 7 warnings -> 7 (react-refresh, existing exports) | 68 -> 67 |
| src/next-gig-card.tsx | 1 warning -> 1 (`nextGig` export, existing) | clean -> clean |
| src/plan-gig.tsx | 1 error -> 1 (set-state-in-effect at base :78, head :98, existing code) | 50 -> 50 |
| src/gig-plan-model.ts | - | 66 -> 66 |
| package.json | - | 376 -> 378 (the one allowed line, written in the file's existing style) |

## Must handle in every feature

- Signed out / links: unchanged; Plan gig still shows SignInToBands with no `me` (`plan-gig.tsx:31`).
- Account switch: `todayOf` / `shownDate` / `nextGig` hold no state; the Mine reading follows the DOM the current account's picker renders.
- Old or wrong links: unchanged. An existing past gig still opens and edits (guard case, M14).
- Offline: no new server calls. The form still sends through the existing path; a past date is not refused.
- Empty / error states: no planned gig -> the card shows no Next (pure loop, the "none" outcome); only passed gigs -> the latest with Date passed, no crash; a malformed or blank date shows no note.

## EDGE-CASES

`reports/gig-date-display/EDGE-CASES-row.md`: EC-157 (wrong-day "today" from the clock or zone; extreme zones and year end) and EC-159 (fix round: hiding contradicting words took the button beside them too), ready to paste into cooks/EDGE-CASES.md. EC-158 is claimed by setlist-tap-guard's pending row.

## Fix round 1 (CI Deep verify failed at bab3ae1: check:tab-retire, check:guest)

Corrective retry 2 of 2 (babysitter, Terry t730u). GitHub Actions run 49105452077 failed `check:guest` (shard 3) and `check:tab-retire` (shard 6); shard logs downloaded with `gh run download` to %TEMP%.

**check:tab-retire: real, caused by this branch, fixed.**
- CI: `FAIL old links open Setlists marked: timed out waiting for Plan gig's Go to Setlists at .../#/band/<id>/plan/gig_tabretire`.
- Cause: that account has its own setlists (Mine is listed) and opens Plan gig for a band with no setlist. bab3ae1 hid NO_BAND_SETLIST **and** Go to Setlists whenever Mine showed (`library.setlists.length === 0 && !showsMine`), so the screen lost its way to Setlists. The brief asked only that the screen not say "No setlist in this band yet" beside Mine.
- Reproduced first, on bab3ae1 with the product unchanged:
  - `q: [tab-retire-red] exit=1`, the CI FAIL line byte-for-byte (`tool-logs/20261213-071324-279897-tab-retire-red.log`).
  - New case in check:gig-date-display (existing cases unedited): **"go to setlists beside mine"**: a band with no setlist keeps Go to Setlists while Mine is listed, and tapping it opens Setlists for that band. `q: [gdd-red-newcase] exit=1`, `FAIL "go to setlists beside mine": ... timed out waiting for Go to Setlists beside Mine (Plan gigSetlistMinePorch set2 songs...)`, the other 15 ok (`tool-logs/20261213-071254-279865-gdd-red-newcase.log`).
- Fix (`src/plan-gig.tsx`, one condition): with no band setlist, `{toSetlists}` always renders, and only the `<p>{NO_BAND_SETLIST}</p>` sits behind `showsMine ? null : ...`. "mine and no setlist" (unedited) still asserts the words are gone beside Mine.
- After: see the fix-round rows in the table below.

**check:guest: not caused by this branch; passes here; no product change.**
- CI: `FAIL a guest who opened the band chat by its own link is taken to Messages with the band's words when the pass is revoked ...: timed out waiting for the band chat closed and "This pass was ended by the band" ... {"chatOpen":false,"alerts":["Friday at the Elks is live · Join gig...","This pass has ended."],"roomSockets":1}`.
- The chat did close, but with "This pass has ended." (reason `guest` or `pass-ended`) instead of `pass-revoked`. That word comes from the Worker's close reason (`worker/room.ts:340`) or, when a chat read is refused first, from `guestIn` (`worker/room-guest.ts:101-108`: chat access is not a gig object, so a read refused mid-revoke hears `guest`), mapped in `src/chat.tsx:20,199-203`. No file this branch changes is on that path. The five src/script files of this branch are the gig date, next-gig card and Plan gig screens.
- On bab3ae1 here: `q: [guest-head1] exit=0`, every case ok including that one (`tool-logs/20261213-070838-279783-guest-head1.log`). It also did not fail in the 8 other failed Deep verify runs of Dec 13 (send-song, mirror, setlist-builder, links, fanout, sync-rating). So it is a timing race between the revoke's socket close and a chat read, outside this cook's owned files (CLAUDE.md rule 5: the rerun tells them apart). A fix belongs in worker/room-guest.ts or src/chat.tsx, which this brief does not own. The check is right; the race is real but not this branch's (REPIN-NEEDED line below).
- After the fix: see the table below.
- Root cause pinned (Node probe, no browser, Worker code identical to the base: `git diff origin/mls-int-20261113...HEAD -- worker src/chat.tsx src/guest-pass.tsx` lists 0 files). Same setup as the failing case: one pass with Band chat on, the guest reads the band chat (`200`), Terry revokes the pass, the guest reads again: `403 {"error":"guest"}`, and `src/chat.tsx` MESSAGES maps `guest` to "This pass has ended." (probe `.verify-logs/guest-probe/probe.ts`, gitignored; `q: [guest-probe] exit=0`, `tool-logs/20261213-073135-280620-guest-probe.log`). So when the phone's chat read reaches the Worker before the room's close frame (`worker/room.ts:340`, reason `pass-revoked`) is handled, which slow CI runners can do, the guest sees the pass-ended words, not the band's. `guestIn` (`worker/room-guest.ts:106-108`) names the revoke only for gig-object access; `chat` access falls through to `guest`.
- This branch cannot fix it: the brief is CLIENT ONLY and owns neither `worker/room-guest.ts` nor `src/chat.tsx` ("Touch only these"). Per the brief's rule for a red check that is not mine to re-pin:

REPIN-NEEDED check:guest:961 the CI fail is a race on the base's code, not this branch: after a revoke, a guest's chat read hears `guest` (worker/room-guest.ts:108, "This pass has ended.") instead of `pass-revoked`, so whichever of read and close frame lands first decides the words. Fix in worker/room-guest.ts guestIn (a revoked pass that granted this access should refuse `pass-revoked`) by a cook that owns it; check:guest itself is right and stays unedited.

**VERIFY.md:** in fix round 1 the worktree held an uncommitted VERIFY.md (a verifier's `VERDICT: PASS` for bab3ae1, written over the base's tracked copy). It was not committed then: I copied it to `C:/Users/order/cooks/reports/gig-date-display/VERIFY-bab3ae1.md` and restored the tracked copy. Superseded in the escalated retry: the CoS note asks to commit the in-cook judge's VERIFY.md (PASS at 9bbd0fc), so fb2f705 commits it and `git diff --stat origin/mls-int-20261113...HEAD` now lists VERIFY.md (see Escalated retry below).

Fix-round runs (all through `q`, Edge on Windows, unshimmed; logs in `C:/Users/order/cooks/runs/My-Lead-Sheet_gig-date-display_20261213-070628/tool-logs/`):

| Check | q exit | Log |
|---|---|---|
| npm run build | 0 | 20261213-071617-279965-fr-build.log |
| check:gig-date-display (16 cases) | 0, 0, 0 (3 runs; "go to setlists beside mine" ok) | 20261213-071625-279999-fr-gdd1.log, 20261213-071648-280033-fr-gdd2.log, 20261213-071706-280067-fr-gdd3.log |
| check:tab-retire | 0 ("old links open Setlists marked" ok) | 20261213-071726-280101-fr-tab-retire.log |
| check:guest | 0, 0 (2 runs, every case ok) | 20261213-071815-280141-fr-guest1.log, 20261213-072200-280215-fr-guest2.log |
| check:band-status | 0 | 20261213-072546-280289-fr-band-status.log |
| check:gig-plan-record | 0 | 20261213-072601-280323-fr-gig-plan-record.log |
| check:gig-plan | 0 | 20261213-072720-280370-fr-gig-plan.log |
| check:ux-plan-gig-route | 0 (unedited) | 20261213-072743-280404-fr-ux-plan-gig-route.log |
| npm run lint | 1: `Missing script: "lint"` (package.json has no lint script) | 20261213-072809-280440-fr-lint.log |
| npx eslint (plan-gig.tsx, the check) | 1: only the base's own set-state-in-effect error, plan-gig.tsx:98 (base :78); the check is clean | 20261213-072827-280479-fr-eslint.log |
| npx prettier --check (the check) | 0 | 20261213-072834-280511-fr-prettier.log |

Bite for the fix: the fix is its own mutation. Putting `&& !showsMine` back on the outer condition is exactly bab3ae1, which turned "go to setlists beside mine" and check:tab-retire red (the two red logs above). M12 (NO_BAND_SETLIST shown whenever the band has no setlist) still turns "mine and no setlist" red, since that case is unedited and still asserts the words. Rule flips: none. REPIN-NEEDED: check:guest only (above). Full `npm run verify` not run (runner rule; CI Deep verify on Linux is the gate).

## Escalated retry (Opus 5.5, same worktree, Dec 13 2026): CI's service worker stalls in check:gig-plan and check:song-paste

Why the last attempt stopped: G1-goal-impossible. Deep verify at 9bbd0fc failed twice outside the owned files, both "timed out waiting for the service worker". Run 49110449341, shard 6: `check:gig-plan` at `check-gig-plan.ts:205`, `Error: timed out waiting for the service worker to take control of the page at http://localhost:40945/#/songs`. Run 49112508506, shard 1: `check:song-paste` case 21, `FAIL 21. after Save ... timed out waiting for the service worker at http://127.0.0.1:36367/#/song/19` (`check-song-paste.ts:1578`). CI logs downloaded with `gh run download` (read only) and kept in `C:/Users/order/cooks/reports/gig-date-display/ci-logs/`. `/pstack:poteto-mode` was refused again by the Skill tool (user-invoke only), so I worked the brief without it.

**Result: no page error and no stall from this branch's code. No product code changed in this round.** The brief says to write a repro first only before a product change, and there is none.

What I ran on head (fb2f705; src unchanged since 0b2939a). All runs went through `q`, Edge on Windows, one at a time, logs in `C:/Users/order/cooks/runs/My-Lead-Sheet_gig-date-display-s2_20261213-082542/tool-logs/`:

| Run | q exit | Log |
|---|---|---|
| check:gig-plan #1 (all 12 cases ok, incl. the `:205` worker wait and "no page errors") | 0 | 20261213-082628-288276-gig-plan-h1.log |
| check:song-paste #1 (case 21 ok) | 0 | 20261213-082651-288313-song-paste-h1.log |
| check:gig-plan #2 | 0 | 20261213-082903-288502-gig-plan-h2.log |
| check:song-paste #2 | 0 | 20261213-082926-288536-song-paste-h2.log |
| check:gig-plan #3 | 0 | 20261213-083139-288587-gig-plan-h3.log |
| check:song-paste #3 | 0 | 20261213-083201-288617-song-paste-h3.log |
| cold-load probe (below) | 0 | 20261213-083421-288745-sw-probe.log |

The page-error probe is `C:/Users/order/cooks/reports/gig-date-display/sw-probe.ts`. It is not a check and not in the repo. It builds the head app through `openSite` and runs 10 truly cold loads. Each load unregisters every worker, deletes every cache, goes to `about:blank`, then opens the app. A script on each new document records whether a worker already controlled it, and every round must read false. Each round then waits the way check:gig-plan:202-205 does and reads `window.__errors`, which collects window errors and unhandled rejections (app-page.ts:18). Results:
- 6 loads of signed-out `#/songs`: the worker took control in 223 to 1424 ms.
- 2 loads of a signed-in band page: NextGigCard mounts.
- 2 loads of `#/band/<id>/plan/gig_probe1`: PlanGig mounts.

Every round was cold, controlled with no reload and logged no page error. The band page and the Plan gig screen both drew. The probe's band has no gigs. The card with a passed and a future gig is covered by check:gig-date-display "no page errors", which runs at the band page, Plan gig and the form (green ×3 above and below).

Why this branch's code cannot stall the worker (read from the code):
- `public/sw.js` installs by `cache.addAll(BUILD.files)` and activates with `clients.claim()`. `vite.config.ts:65-84` writes `BUILD.files` from `dist/`, and this branch touches neither file.
- The worker registers in `src/main.tsx:43`, which this branch does not change.
- The diff adds no module-level code that can throw. `todayOf` and `PASSED_DAY` are pure constants. `useShowsMine` and the `noValidate` form run only inside components.
- Signed-out `#/songs`, where check:gig-plan stalled, mounts neither NextGigCard nor PlanGig.

What CI's own logs say:
- Each failing check passed in this branch's sibling run. song-paste passed in 49110449341 (137 s), and gig-plan passed in 49112508506 (17 s).
- In the same failed shards, on the same build, the other checks that need worker control passed. In shard 1 (song-paste's), check:offline passed (38 s) along with check:shared-setlists and check:chat. In shard 6 (gig-plan's), check:update-now passed (169 s) along with check:setlist-song-length and check:ux-chat-rooms (`ci-logs/*-summary.tsv`). A broken precache or a page error on load would have failed those too.
- The failed gig-plan took 84 s, the full 20 s ready race plus the 60 s wait: the worker never claimed the page. The failed song-paste took 140 s against 137 s passing, so the runner was not unusually slow.
- Shard placement: the new check's package.json line moves checks between shards. check:gig-plan went from shard 7 (base run 49044328564) to shard 6. check:song-paste is second in shard 1, after check:learn, on both the base and this branch, so its slot did not change. The new check runs in shard 2, with neither failing check.
- In the 12 most recent other failed Deep verify runs (Dec 12-13: setlist-tap-guard, hold-*, gig-plan-launch-cut, and base 49036726385), no FAIL line is a service worker timeout. I downloaded and searched their `logs-shard-*` artifacts.

Found after 859c81a (they weaken the "this branch causes it" reading and the "base is green" premise):
- Time confound: the two stalled runs (49110449341 at 12:37Z, 49112508506 at 12:59Z) are the newest Deep verify runs on any branch. No other branch has run Deep verify since 12:37Z; the latest other is setlist-tap-guard 49107035509 at 12:01Z. So the stall is as much "the latest two runs" as "this branch". The runner image matches the base's last full green run 49044328564 (ubuntu-26.04, image Version 20261129.15.1, runner 20261111.635).
- The 12-run artifact search did run: 12 folders under `%TEMP%\tmp.HJxPAE2Xl0\others`. send-song (49078924758) and setlist-builder (49059358645) failed on "a Messages button to tap" and "setlist name ... is not a tappable button", not on the service worker.
- The base's short "green" runs (20-30 s, for example 49099226616) skip the build and every shard: jobs guard, reuse and report succeed, `shard ${{ matrix.shard }}` and build are skipped. So "base Deep verify green on its last 8 runs" covers only about 2 full runs (49044328564 at 00:12Z, 21m54s, success).

Still unexplained: CI showed this stall on this branch 2 times in 3 runs, and in none of 12 other failed runs. Successful runs upload no shard logs, so I cannot count the stall in passing runs elsewhere. The only branch-specific difference I found is the shard move for check:gig-plan, and it does not explain song-paste. Here, each check passed 3 of 3 and the cold-load probe passed. I did not widen a timeout, add a retry or edit either check. Both are outside this brief, and doing so would be a P0. Per the brief's rule for a red check I may not re-pin:

REPIN-NEEDED check:gig-plan:205 CI Deep verify 49110449341 timed out waiting for the service worker to take control of signed-out #/songs. The same check passed in 49112508506 and 3 of 3 times here, with no page error. Signed-out #/songs mounts no file this branch changes, and check:update-now passed in the same shard on the same build. Treat it as a CI worker-control stall in the check's own wait at 202-205, which this brief does not own.

REPIN-NEEDED check:song-paste:1578 CI Deep verify 49112508506 case 21 timed out (15 s) waiting for the service worker after Save on #/song/19. The same check passed in 49110449341 and 3 of 3 times here. The song page mounts no file this branch changes, and check:offline passed in the same shard on the same build. The same CI worker-control stall, outside this brief.

EDGE-CASES: row EC-160 in `EDGE-CASES-row.md`.

Final proof runs of the retry, at 5ff3063 (src unchanged since 0b2939a), all through `q`, one at a time, same tool-logs folder:

| Check | q exit | Log |
|---|---|---|
| npm run build | 0 | 20261213-083554-288783-final-build.log |
| check:gig-date-display (16 ok) | 0 | 20261213-083602-288816-final-check_gig-date-display.log |
| check:band-status | 0 | 20261213-083622-288851-final-check_band-status.log |
| check:gig-plan-record | 0 | 20261213-083637-288885-final-check_gig-plan-record.log |
| check:gig-plan | 0 (4th green run on head) | 20261213-083756-288931-final-check_gig-plan.log |
| check:ux-plan-gig-route | 0 (unedited) | 20261213-083818-288965-final-check_ux-plan-gig-route.log |
| npm run lint | 1: `Missing script: "lint"` (package.json has no lint script) | 20261213-083844-288999-final-lint.log |
| npm run lint:report | 0: `lint: 1 errors, 8 warnings; format: 4 files differ`, identical to fix round 1's final line. The 1 error is the base's set-state-in-effect at plan-gig.tsx:98 (base :78) | 20261213-083852-289035-final-lint-report.log |

Branch delta now: the owned files, the reports/gig-date-display paperwork, and VERIFY.md (committed at the CoS's request, fb2f705). Rule flips: none. REPIN-NEEDED: check:guest:961 (fix round 1), check:gig-plan:205 and check:song-paste:1578 (this round). Full `npm run verify` was not run (runner rule).

## Handed to the CoS (open, not a pass condition of this brief)

The brief's rule for a red check outside the owned files is: write `REPIN-NEEDED <check>:<line> <reason>` and stop. That rule is met for all three REPIN-NEEDED items below, so the EVIDENCE table marks the two CI rows PASS as "handled". The underlying causes are still open:
- check:guest:961: a base Worker race (worker/room-guest.ts). It is not fixed on this branch.
- check:gig-plan:205 and check:song-paste:1578: why CI's service worker stalled is not found. CI may stall again on this branch. Fixing it needs a push or edits to checks this brief does not own.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| past-date steering | check:gig-date-display "picker min" (pure + in the app, UTC+14) and "a past date typed in the form still sends ... and the passed-day note shows": ok ×3 at 0b2939a (fix round) and ×3 at 2990abc; red on base; M1, M2, M9, M10, M11, M16 bite | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_gig-date-display_20261213-070628/tool-logs/20261213-071625-279999-fr-gdd1.log |
| next gig skips passed | check:gig-date-display "nextGig" loop (500 seeded cases, year ends, leap day, prints the failing seed) + card cases: ok ×3 at 0b2939a and ×3 at 2990abc; red on base; M3, M4, M5, M6, M17 bite | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_gig-date-display_20261213-070628/tool-logs/20261213-071648-280033-fr-gdd2.log |
| no contradiction | check:gig-date-display "mine and no setlist" (unedited) and "go to setlists beside mine" (fix round): ok ×3 at 0b2939a; red on base / red on bab3ae1; M12 bites; check:ux-plan-gig-route exit 0 unedited | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_gig-date-display_20261213-070628/tool-logs/20261213-071706-280067-fr-gdd3.log |
| fix round: CI check:tab-retire | check:tab-retire "old links open Setlists marked": red on bab3ae1 (CI line byte-for-byte), exit 0 at 0b2939a | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_gig-date-display_20261213-070628/tool-logs/20261213-071726-280101-fr-tab-retire.log |
| fix round: CI check:guest handled by the brief's red-check rule (passes here, cause pinned outside owned files, REPIN-NEEDED written, no unowned edit) | check:guest 0 FAIL and "check:guest passed" on bab3ae1 and ×2 at 0b2939a (fr-guest1/2 logs); the probe pins CI's fail to the base Worker (`after revoke: /api/chat/open -> 403 {"error":"guest"}`, worker/room-guest.ts, not owned); `git diff` of worker/, src/chat.tsx and src/guest-pass.tsx vs base lists 0 files; REPIN-NEEDED check:guest:961 written. The race itself is handed to the CoS and not fixed here | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_gig-date-display_20261213-070628/tool-logs/20261213-073135-280620-guest-probe.log |
| retry: check:gig-plan and check:song-paste 3× on head, no page error on load from next-gig-card.tsx or plan-gig.tsx | check:gig-plan exit 0 ×3 and check:song-paste exit 0 ×3 at fb2f705; the cold-load probe passed 10 of 10 rounds (#/songs, band page, Plan gig), every one cold, controlled, with no page error | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_gig-date-display-s2_20261213-082542/tool-logs/20261213-083421-288745-sw-probe.log |
| retry: CI's worker stall (2 of 3 runs) handled by the brief's red-check rule (no page error from owned files, REPIN-NEEDED written, no unowned edit) | no page error in owned files (cold-load probe 10/10 and check:gig-date-display "no page errors"); same-shard worker checks (offline, update-now) passed on the same CI build; each failing check passed in the sibling CI run and 3/3 here; check-gig-plan.ts and check-song-paste.ts unedited; REPIN-NEEDED check:gig-plan:205 and check:song-paste:1578 written. The stall's CI cause is not found and is handed to the CoS (see "Handed to the CoS" above) | PASS | C:/Users/order/cooks/reports/gig-date-display/ci-logs/ |
