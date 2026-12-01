# PR #154 focused fix: Settings closes after a menu-key open (M7, M18, M22 on Linux CI)

## HANDOFF

- GOAL: Make PR #154 (p5-metronome-icon, branch cook/p5-metronome-icon, head 2d7900f) pass check:metronome-icon M7, M18 and M22 on Linux/CI so Settings closes after a menu-key or long-press contextmenu open, then pass a fresh Deep verify and merge into mls-int-20261113.
- DECIDED: Terry Dec 1, 2026, 10:54 AM ET (card t1014s4842): one more focused fix, this scope only. claude-opus-5-5, effort high, 90-minute cap, context 140K. Work in this detached worktree at 2d7900f; commit here; the launcher plain-pushes cook/p5-metronome-icon and re-queues a fresh Deep verify. If that verify FAILs, park PR 154 for good and tell Terry.
- REJECTED: weakening, skipping, renaming or loosening any check; retries, wider timeouts or looser until() waits; new product behavior outside the Settings-close path; a new PR; force-push; Preview or Live; touching main or Brian's repo; editing PR #155; merging current int.
- Ruled out: a green Windows run as done; redoing the f80d901 pointer/click-swallow work unless comparison shows it is the cause; naming this cook -fix-deep; a fourth fix.
- DONE MEANS: (0) comparison map and cause here; (1) a case red on this head, green after; (2) build, check:portable, check:metronome-icon exit 0, three runs if possible; (3) one EDGE-CASES row; (4) this report.
- SOURCE: CI run 46598341398 at 2d7900f, scripts/check-metronome-icon.ts closePanel().
- NEEDS TERRY: none (but see "Premise" below: the cause is in the check, not the product).

## Map (written before any change)

### What CI says

| Run | Head | Deep verify | check:metronome-icon |
|---|---|---|---|
| 46564648407 | 844d1fb (PR tip before the int merge) | success | green |
| 46592988722 | 5c98758 (merge of 844d1fb + int 4bd95af, #152 drawer in) | success | `check:metronome-icon 0 98s 1` (green, first attempt) |
| 46598341398 | 2d7900f (5c98758 + f80d901) | failure | `1 281s 2`: M7, M18, M22 "timed out waiting for Settings to close over the song at #/settings/song/801", same 3 on the retry |

So the #152 merge is not the cause: the merge head 5c98758 already holds src/stage-bar.tsx and src/stage.css and passed
check:metronome-icon on Linux. The break arrives with f80d901 (5c98758..2d7900f).

### Files per range

- 844d1fb..5c98758 (the int merge): FIX-PROOF.txt, REPORT.md, VERIFY.md, package.json, scripts/check-leader-drawer.ts,
  scripts/check-setlist-builder.ts, src/band-setlist-view.tsx, src/library-lists.tsx, src/setlist-builder-model.ts,
  src/setlist-builder.css, src/setlist-builder.tsx, src/setlist-runtime-total.tsx, src/stage-bar.tsx, src/stage.css.
  Nothing on the Settings open or close path (settings.tsx, settings.css, controls.tsx, hooks.ts unchanged).
- 5c98758..2d7900f (f80d901): src/hooks.ts (useHold judges a press by its event times, swallow per pointer id),
  src/metronome-view.tsx (one comment), scripts/check-metronome-icon.ts, scripts/check-gig-check-in.ts, scripts/chrome.ts
  (EPERM-tolerant profile cleanup).

### How the menu key opens Settings

M7, M18 and M22 send the menu key as `icon.dispatchEvent(new MouseEvent("contextmenu"))`. `useHold.onContextMenu`
(src/hooks.ts) prevents the browser menu and calls `fire()`; with no press down it adds nothing to `swallow` and calls
`onHold`, which is `openSettings(METRONOME_GROUP)` (src/controls.tsx:372). Settings mounts `dialog.settings-panel`
(src/settings.tsx:204) and scrolls its Metronome group under the sticky header.

### How Close is meant to close it

Close is the header's `button[aria-label=Close]` with `onClick={closeSettings}` (src/settings.tsx:207). closeSettings
puts the song back in the address, the panel unmounts, and the song's metronome icon is back. Nothing in useHold
touches that button: its handlers sit on the icon only.

### What breaks it

`.settings-panel` slides in over 220 ms from `translateX(100%)` (src/settings.css:233, :263); `prefers-reduced-motion:
reduce` turns that off (src/settings.css:474). Linux CI Chrome runs with motion; laptop Edge reports reduced motion.

f80d901 changed the check, not only the hook. Before it, M7 and M18 slept 300 ms after the menu key, then asserted
Settings and tapped Close: by then the 220 ms slide was over. f80d901 replaced each `sleep(300)` with a 50 ms poll
`until(SETTINGS_AT_METRONOME)` and added M22's menu-key part the same way, so `closePanel()` now measures Close's
rect within a frame or two of the panel mounting, while it is still sliding in from the right. `touch()` reads
`getBoundingClientRect()` once and taps that point one CDP round trip later. The panel has moved left meanwhile, so the
tap lands to the right of Close (at 360 px it can land off the panel's button entirely). Close never gets a click, the
address stays `#/settings/song/801`, and the until() times out. On Windows the slide never runs, so the stale point is
the real point and the cases pass. That is why three Windows runs at f80d901 were green and CI is red every time.

## Premise

The handoff's premise was "the #152 merge broke the product's Close path". CI history refutes it (5c98758 green).
The product's Close path is unchanged and works; the check taps a moving target. The fix is in the check's tap helper,
and the proof is a check that runs with CI's motion on the laptop too.

The premise was tested directly before any fix: with motion pinned, removing `.settings-panel`'s slide (scratch
mutation, reverted) turns M7, M18 and M22 green on this head. The slide alone decides them.

## Fix

Two commits on 2d7900f, check-only. No product file changed (`git diff 2d7900f -- src` is empty).

1. 3be7285, test first. `scripts/check-metronome-icon.ts` pins `prefers-reduced-motion: no-preference` (`MOTION`)
   on all three sites and restores it after M12's reduced-motion probe, so the laptop runs what Linux CI runs.
2. c09c931, the fix. `touch()` waits for finite running animations on the target or its ancestors to finish, then
   scrolls it into view, measures, and taps. closePanel()'s until(), its 8 s limit and every assertion are unchanged.
   No retry was added. The wait is the slide itself (220 ms); an infinite animation (the beat dot) is never awaited.

Why the check, not the product. The product's Close path is unchanged since 5c98758, which passed on CI. The slide is
the shipped design (06cc00a "Settings slides in as a panel"). Removing it would be new product behavior the handoff
rejects. A person aims at where Close is, so a tap measured one frame into a slide is not a thing a player does.

## Red, then green (all logs in runs/...fix-focused_20261201-110419/tool-logs)

| Run | Tree | Result |
|---|---|---|
| red-motion | 2d7900f + 3be7285 | exit=1, `FAIL M7`, `FAIL M18`, `FAIL M22`, each "timed out waiting for Settings to close over the song at #/settings/song/801" (CI's text) |
| mut-noslide | 3be7285 + `.settings-panel { animation: none }` | exit=0, M7 M18 M22 ok (premise test, reverted) |
| green-1 | c09c931 | exit=1, M7 M18 M22 ok; `FAIL M23` "a tap through a busy page: data-state reads off, not sound (Settings panels open: 1)" |
| green-2 | c09c931 | exit=1, M7 M18 M22 ok; `FAIL M12` "1280 px tap 2: data-state reads sound, not dot (Settings panels open: 1)" |
| green-3, green-4, green-5 | c09c931 | exit=0, 24 ok each, three in a row |
| mut-close-dead | c09c931 + Close's onClick removed | exit=1, FAIL M6 M7 M15 M17 M18 M19 M22 M23 (the fixed tap still guards Close) |
| build, build3 | c09c931 | exit=0 |
| portable | c09c931 | exit=0 |

## Open: M12 and M23 on the laptop under motion

Runs green-1 and green-2 each failed one case where a 40 ms CDP touch tap on the icon opened Settings instead of
stepping. That is `useHold`'s busy-page judgment from f80d901 (src/hooks.ts `due`, `BUSY_GAP_MS`). Those taps go
through `tapIcon` in scripts/metronome-page.ts, not the `touch()` this fix changed, so the motion pin is the only
change of mine that reaches them.
Each case passed in the other five motion runs on this machine, and CI passed both in both attempts at 2d7900f (with
motion). The handoff rules out reworking the f80d901 hold timing, so I left it alone. If the fresh Deep verify fails
M12 or M23, that is this, not the close path: a press delivered late enough that the hook's 500 ms timer fires with
no frame gap it can see.

## Lessons

- test-pair: the happy path is M7/M18/M22 green; the failure case is mut-close-dead (a dead Close fails 8 cases).
- state-machine: the bad transition here is a tap during the panel's entrance; M18 also runs open, Close, reopen.
- layout-width, hit-target, stale-ui, data-shape: no screen, control, shared state or stored shape changed.

## Principles

- Attack the Premise: the handoff assumed the #152 merge broke Close. CI history (5c98758 green) and the no-slide
  mutation tested it before any fix, which moved the fix from the stage bar to the check's tap helper.
- Fix Root Causes: reproduce first (motion pinned), and fix the pattern. `touch()` serves every Close in the check,
  so one helper change covers M7, M18, M22 and the other closePanel/closeSheet callers.

## EDGE-CASES

EC-60 appended to cooks\EDGE-CASES.md and copied to cooks\reports\pr154-focused-fix\EDGE-CASES-rows.md.

---

# Merged from origin/mls-int-20261113 (route-metro-polish and leader-drawer reports, kept as written)

## HANDOFF
GOAL: A bad address such as `#/setlists/nope` shows an honest missing page and a way back, not the Songs list. If the sheet still shows a metronome status word, it says "Playing" while it runs and "Off" when stopped. DONE on cook/route-metro-polish (dd201b0 tests, 67388b7 product, ad44407 chrome.ts teardown per CoS ruling 3, 0242f9a R1 patch per CoS ruling 1, last commit docs). Not pushed; the runner pushes and opens the PR into mls-int-20261113.
DECIDED: Opus 5.5 (`claude-opus-5-5`, effort high), branch `cook/route-metro-polish` off `origin/mls-int-20261113` 4bd95af. B21: `parseHash` (src/route.ts) now matches `/songs` explicitly and returns `{ name: "missing", from, link }` for any address the app never writes (`from` = the tab named by a `/setlists/`, `/bands/` or `/songs/` prefix, else songs; `link` = a `/c/...` code link). New src/missing-page.tsx: "That page isn't here." or "That link isn't working. Ask for a fresh one.", plus two 44 px links (Back to that tab, and My Songs or Setlists); the header Back goes to `#/<from>` too. D2 `#/c/BADCODE123QA` goes through `parseHash`, so it is covered (case 9d). A10 `#/song/99999` keeps its missing-song page (9e). src/App.tsx needed 3 lines (import, `missing` hides the tabs, one render line) because the existing render had no generic missing page; 484 lines, under the cap. A12: on this base the pad still said "On", so it now says "Playing"/"Off" (src/metronome-view.tsx, one line). p5-metronome-icon (PR #154, open, not in the base) removes the status word entirely. When #154 merges, take #154's side of metronome-view.tsx and check-metronome.ts; A12 is then closed because no word remains. Dot/Sound "On" labels untouched.
REJECTED: a router redesign; tab renames; metronome retiming; the amber-dot cook; a "Playing" label added on top of #154's icon.
Ruled out: treating "On" as finished copy (it was still visible on this base, so A12 shipped green here, with the #154 seam noted).
DONE MEANS: met. Session 3 (CoS rulings 2026-12-01 6:55 AM ET), head 0242f9a: three rounds in a row of `npm run build`, `check:routes`, `check:settings-panel`, `check:metronome`, `check:portable`, `check:one-copy`, 18 of 18 exit=0, 0 FAIL lines in any log (check:routes `all passed` with 38 ok each round; R1 ok each round). B21 cases red on the head (`check:routes: 7 failed`, 9/9a-9d/9f/9g FAIL with `"selectedTab":"tab-songs"`) and green here. A12 red on the head (`got "MetronomeOn"`) and green here. `npm run build`, `check:routes`, `check:metronome`, `check:portable`, `check:one-copy` exit=0 three rounds in a row at 67388b7 (r1-r3, plus a 4th) and again in rounds A, B and C at 4357e81, whose tested code is identical to the final head. Later check:routes runs hit an intermittent gig-page teardown EPERM on Windows, with every case ok; it fails the untouched base 4 of 4 times (see Session 1 proof runs). Session 2, head f384d73 (src and tests byte-identical to 67388b7): rounds 6, 7, 8 and 9 had all five gates exit=0, four rounds in a row. Earlier rounds 1 and 2 were green, and in rounds 3, 4 and 5 check:routes alone was exit=1 on that same teardown EPERM with 38 of 38 cases ok. The untouched base in a scratch worktree gave 2 of 3 exit=1 with the same EPERM in the same session. VERIFY.md (prepended section) has no open P0-P2. No lint script exists.
SOURCE: DataMuse report (A12, B21, D2, A10), Nov 29 2026; Battery B, Nov 13 2026; `src/route.ts` `parseHash`; `src/metronome-view.tsx` status line; Terry t827u.
NEEDS TERRY: none. The CoS answered the decisions that were open (DECISIONS.md, 2026-12-01 6:55 AM ET). Ruling 1: the `asBefore` patch to check:settings-panel R1 was applied exactly as written (0242f9a). The QUESTIONS.md entry is stamped ANSWERED. Ruling 2: src/App.tsx (+2/-1) stays. With App.tsx at the base, the bad address draws an empty page under a Songs tab (9a `{"missing":null,"links":[]}`). Ruling 3: the gig-page EPERM was confirmed to come from the temp-profile removal in the scripts/chrome.ts teardown, after every case ran. Only that teardown changed (ad44407). No advisor tool was available, so none was consulted.
Context budget: 140K (sessions 0 and 1 each hit it and handed off; session 2 parked on the owner; session 3 applied the rulings and finished).

# REPORT: route-metro-polish

## Session 3: CoS rulings applied (2026-12-01; logs in runs/My-Lead-Sheet_route-metro-polish_20261201-100452/tool-logs)
- Step 1: removed this cook's 5 stale `%TEMP%\check-routes-*chrome-*` folders. 0 were left.
- Ruling 3 diagnosis: the old logs only have the message, with no stack: `EPERM, Permission denied: \\?\...\Temp\check-routes-gig-chrome-h16Pug` (20261201-063423 s3-base-routes1). A folder named `<name>-chrome-*` is created only by `mkdtempSync` at scripts/chrome.ts:79, the profile, and removed only at chrome.ts:128 in `close()`. The build output is `check-routes-gig-*` and the page folder is `check-routes-page-*`. The FAIL comes under the drill "the gig page" right after `ok 4e`, its last case, so it is thrown from gigCase's `finally { await site.close() }`. Launch is not the source, since Edge served cases 4a-4e. Read-only: the session-2 svchost PIDs 54564, 49064 and 36468 no longer host any service, and 0 msedge.exe were running. Nothing was stopped.
- ad44407 (chrome.ts teardown only): a bounded wait of up to 10 s for the browser to exit, `maxRetries: 10` kept, and a removal that still fails prints `WARN leftover temp profile <path>: <code>` on stderr instead of throwing. The first run after the change printed `WARN leftover temp profile ...check-routes-gig-chrome-P5nUAf: EPERM`, then `check:routes: all passed`. That confirms the source live. No case, assertion, skip, timeout or test retry changed.
- 0242f9a: the R1 `asBefore` patch from QUESTIONS.md, exactly as written (+10/-2). The first run was exit=0 with `ok R1`.
- Three rounds in a row at 0242f9a, run one at a time (one browser at a time):

| round | build | check:routes | check:settings-panel | check:metronome | check:portable | check:one-copy |
|---|---|---|---|---|---|---|
| r1 | exit=0 | exit=0 (all passed, 38 ok) | exit=0 (R1 ok) | exit=0 | exit=0 | exit=0 |
| r2 | exit=0 | exit=0 (all passed) | exit=0 (R1 ok) | exit=0 | exit=0 | exit=0 |
| r3 | exit=0 | exit=0 (all passed) | exit=0 (R1 ok) | exit=0 | exit=0 | exit=0 |

- `grep -c "^FAIL"` is 0 in all 18 logs. Two runs printed the ruled WARN line (r1 settings-panel leader profile, r2 routes gig profile), and both exited 0 with every case ok. No lint script exists in package.json.
- The pstack:poteto-mode skill again refused model invocation, so it was not used.

## What the player sees
Signed out at 360 px in Edge (real build, `route-metro-polish-proof/__setlists_nope.png`): `#/setlists/nope` reads "That page isn't here." with "Back to Setlists" and "Back to My Songs", and the header Back arrow. `#/c/BADCODE123QA` reads "That link isn't working. Ask for a fresh one." `#/setlists` still opens Setlists. The metronome pad ends in "Playing" while it runs and "Off" when it stops.

## Tests first (commit dd201b0, not edited after)
- scripts/check-routes.ts case 9 (pure parseHash table: good addresses unchanged, every app-written href real, bad addresses missing with Back to their tab), browser 9a `#/setlists/nope` typed in at 360 px, 9b `#/setlists/nope/` after a reload signed out, 9c `#/not-a-route`, 9d `#/c/BADCODE123QA` (D2), 9e `#/song/99999` (A10), 9f good/bad/good with no reload (stale-ui, state-machine), 9g 360/390/768/1024/1280/1440 x day/stage, no overflow, 44 px named links (layout-width, hit-target).
- scripts/check-metronome.ts: one tap ends with "Playing", the second tap needs "Off".
- Head 4bd95af: check:routes `7 failed`, check:metronome `got "MetronomeOn"` (logs 20261201-054914-503483-routes-head.log, 20261201-054948-503514-metronome-head.log).

## Checks at 67388b7 (q exit lines; logs in runs/My-Lead-Sheet_route-metro-polish_20261201-054437/tool-logs)
| round | build | check:routes | check:metronome | check:portable | check:one-copy |
|---|---|---|---|---|---|
| r1 | exit=0 | exit=0 (all passed) | exit=0 | exit=0 | exit=0 |
| r2 | exit=0 | exit=0 | exit=0 | exit=0 | exit=0 |
| r3 | exit=0 | exit=0 | exit=0 | exit=0 | exit=0 |
check:settings-panel exit=1 on R1 only, with the file reverted to the base (owner question in QUESTIONS.md; not a named check). check:screens and check:bar exit=0, check:beat-red exit=0 on the rerun (run 1 was the known EPERM teardown). check:ux-metronome-sheet exit=1 with the known Windows font FAIL, identical to the untouched base.

## Cook lessons, proved
- stale-ui: 9f walks good, bad, good routes in one page with no reload; nothing stays behind.
- hit-target: 9g asserts each missing-page link is at least 44 px and has a name.
- state-machine: 9a (typed into the open app) and 9b (fresh reload) are the two ways in; 9f covers the transition back out.
- data-shape: case 9 GOOD_HASHES are old saved and shared links, all of which parse as before.
- layout-width: 9g covers 360/390/768/1024/1280/1440 in day and stage, failing on overflow.
- test-pair: good routes (happy path) and bad addresses (failure case), both written before the product code.

## SKIP / notes
- `/?open=...&code=BAD` search-param landing (src/codes.tsx `landedCode`) still drops silently: not a hash, not owned. SKIP. `/c/BAD` as a path is already an honest Worker page (worker/codes.ts `codeLanding`).
- pstack:poteto-mode cannot be model-invoked (disable-model-invocation), so the brief was worked without it.
- The path jail blocked one read-only grep with `2>/dev/null` in session 0; no write was intended or retried.
- Session 1 first wrote VERIFY.md over the shared log, caught it before committing, restored it, and prepended (30 added, 0 deleted).
- The path jail blocked a second read-only command in session 1: an awk loop that printed the brief (its `do` keyword was read as a write). It was not retried in Bash; the brief was read with the Read tool.

## Files vs the brief (`git diff --stat origin/mls-int-20261113...HEAD`, 12 files)
- Session 3: scripts/check-settings-panel.ts (+10/-2, CoS ruling 1, the `asBefore` patch), scripts/chrome.ts (+12/-2, CoS ruling 3, teardown only) and DECISIONS.md (the rulings, prepended). The session 0-2 notes below about check-settings-panel.ts describe the history before the ruling.
- src/route.ts, scripts/check-routes.ts: owned.
- src/missing-page.tsx: owned ("a small missing-page view only if one does not already exist"). The base has only "That song isn't in this library." (library-lists.tsx:92) and "That setlist isn't in this library." (App.tsx:463); neither is true for `#/not-a-route` or a bad code.
- src/metronome-view.tsx, scripts/check-metronome.ts: owned for A12 (a status word still remained on this base).
- src/App.tsx (+2/-1 lines): "Do not touch App.tsx if you can route the missing page from existing render". The base render draws a screen only for songs, setlists, bands and the song/band/gig/live routes. Proven by experiment: App.tsx at the base with this branch's route.ts and missing-page.tsx makes check:routes 9a-9d, 9f and 9g FAIL, with 9a reading `{"missing":null,"links":[],"songList":false,"setlists":false,"sheet":false,"selectedTab":"tab-songs"}` (log 061917 noapp-routes). App.tsx was restored after.
- REPORT.md, VERIFY.md: required by DONE MEANS. QUESTIONS.md: required by the brief when a check is wrong. All three are prepended, nothing deleted.
- scripts/check-settings-panel.ts: NOT changed on this branch. Session 0 narrowed its R1 fuzz; session 1 reverted that to the base after the judge ruled it a check edit to get past it. R1 now FAILs honestly with `#/live//0?from=setlists parses differently from the base` (log 061741 honest-settings-panel). It is not one of the brief's named checks. The owner decision and proposed patch are in QUESTIONS.md.
- check-routes.ts and check-metronome.ts are unchanged since commit 1 dd201b0 (`git diff --stat dd201b0 HEAD` on them is empty).

## Session 1 proof runs
- Red on the head, re-proven live: base src/route.ts, App.tsx and metronome-view.tsx checked out from 4bd95af and missing-page.tsx moved aside, with the frozen tests kept. check:routes exit=1 `7 failed` (9, 9a-9d, 9f, 9g) and check:metronome exit=1 `got "MetronomeOn"` (logs 060951 redo-head-routes, 061023 redo-head-metronome). src was then restored to HEAD, with an empty status. Those two red runs are the required proof, not a gate failure.
- Green rounds at 4357e81 (same src/scripts as 67388b7): r1, r2, r3 and final were all exit=0.
- After that, check:routes exited 1 four times in a row (061039, 061131, 061159, 061225). Each time it was `FAIL the gig page could not run: EPERM ... check-routes-gig-chrome-*`, with the same ok case list as the green run (diff empty). No Edge process was running and load was 9%, but six old `check-routes-gig-chrome-*` profile folders from earlier runs sat in %TEMP% with files still inside. After removing those leftovers (all from this cook's own runs), check:routes exit=0 and left no folder. Then three fresh rounds A, B and C of all five gates were each exit=0 (logs 061407 to 061611). The teardown sits in the shared scripts/chrome.ts, which this cook did not touch.
- At e561e56 (the revert commit; src, scripts/check-routes.ts, check-metronome.ts and chrome.ts are byte-identical to 4357e81, where rounds A, B and C ran):
  - Rounds X, Y and Z gave build, metronome, portable and one-copy exit=0 every time. check:routes was exit=1 in X, exit=0 in Y and exit=1 in Z. Both failures were only the gig-page EPERM, with the same ok case list as Y.
  - The untouched base 4bd95af (src and scripts checked out in place, then restored) gave check:routes exit=1 4 of 4 times with the same gig-page EPERM (logs 062323 to 062405).
  - Three diagnostic runs at e561e56 gave exit=0, 1, 0, with 0 msedge.exe processes alive right after each one.
- So the gig-page EPERM is an existing Windows laptop flake in the shared Edge cleanup, worse on the untouched base, and not caused by this branch. I stopped re-running rather than shop for a green streak. Every run is listed here.
- The path jail also blocked a memory note about this flake (outside the worktree); it was not retried.

## Session 2 proof runs (head f384d73; logs `*-s3-*` in the same tool-logs folder)
- Before round 1, I removed the 80 `%TEMP%\check-*` folders this run had created since 05:44. Older folders belong to other runs and were left alone.
- Each round runs build, check:routes, check:metronome, check:portable and check:one-copy. Every row is shown:

| round | build | check:routes | metronome | portable | one-copy |
|---|---|---|---|---|---|
| 1 | exit=0 | exit=0 (all passed) | exit=0 | exit=0 | exit=0 |
| 2 | exit=0 | exit=0 | exit=0 | exit=0 | exit=0 |
| 3 | exit=0 | exit=1 (gig-page EPERM only, 38/38 ok) | exit=0 | exit=0 | exit=0 |
| 4 | exit=0 | exit=1 (gig-page EPERM only, 38/38 ok) | exit=0 | exit=0 | exit=0 |
| 5 | exit=0 | exit=1 (gig-page EPERM only, 38/38 ok) | exit=0 | exit=0 | exit=0 |
| 6 | exit=0 | exit=0 (all passed, 38 ok) | exit=0 | exit=0 | exit=0 |
| 7 | exit=0 | exit=0 | exit=0 | exit=0 | exit=0 |
| 8 | exit=0 | exit=0 | exit=0 | exit=0 | exit=0 |
| 9 | exit=0 | exit=0 | exit=0 | exit=0 | exit=0 |

- Rounds 6 through 9 are four full rounds in a row with every gate at exit=0. Rounds 3 to 5 are listed, not hidden.
- Untouched base 4bd95af, in a scratch `git worktree` under %TEMP% (removed after): check:routes exit=1, exit=1, exit=0. Both failures were `FAIL the gig page could not run` with all 30 base cases ok.
- The EPERM comes from `rmSync(profile, … maxRetries: 10)` at scripts/chrome.ts:128, a shared file this cook does not own. After the round 3 failure, the left-over `check-routes-gig-chrome-4av707` folder still held 339 files, and no msedge.exe or check process was running. A plain Remove-Item then deleted it, so the lock is brief. Defender real-time protection is on, and the CPU load was 4%. The likely cause is a scan or a late Edge child process holding fresh profile files. The probe in route-metro-polish-proof hit the same EPERM at chrome.ts:128. The two services started just before the flake began are gpsvc (Group Policy) and wlidsvc (Microsoft Account sign-in). Neither was stopped.
- Real screen re-read: route-metro-polish-proof/__setlists_nope.png at 360 px, signed out (Guest), reads "That page isn't here." with "Back to Setlists" and "Back to My Songs".
- R1 measured (route-metro-polish-proof/r1-probe.ts and r1-probe.log): a read-only copy of R1's own generator (same seed) compares 426 addresses. 263 parse exactly as at c37ec28. All 163 that differ are the base's silent `{"name":"songs"}` fallback that now reads missing, and 0 are anything else, so every well-formed old link parses as before. The 163 include `#/nowhere` 19 times, which is the brief's own case 2 ("another unknown hash … not a silent Songs tab"). No route.ts can satisfy R1 and B21 together.
- check:settings-panel R1 is still parked on the owner. Its generator includes `/nowhere`, `/settingsx` and `//songs`, and it pins each one to the base's `{name:"songs"}`. B21 requires unknown addresses to show the missing page. Keeping the old fallback only for R1's shapes would game the check, so this needs the owner's call (QUESTIONS.md top entry). The brief's Checks line names `check:routes`, `check:metronome` if edited, `npm run build`, `check:portable` and `check:one-copy`. It does not name check:settings-panel.

## HANDOFF
GOAL: After the slim leader bar is back, give the leading phone a quiet pull-up drawer for the C22 stage controls (section jump, count-in, stop, tempo, order, lock, hand-off) that barely shows until wanted and never covers most of the chart.
DECIDED: Opus 5.5 (`claude-opus-5-5`), branch `cook/leader-drawer` off `origin/mls-int-20261113` 660b874, which already holds band-bar-revert (PR #149). `src/stage-bar.tsx` `InGig`'s leading branch renders three layers in the app column: the corner pairs (in a `display: contents` slot that turns `inert` while the drawer is open), a new zero-height `.stage-drawer` layer (z-index 5) on the slim bar's top edge, and the unchanged slim `StageBar`. Closed, the layer shows only a 64x44 "Stage controls" handle (`data-stage-handle`, `aria-expanded`, `aria-controls`), a small translucent chevron pill styled like the corner pairs, 4 px above the bar, centred on the bar (and over Scroll), between the two pairs. Open, a 153 px sheet rises from the bar's top over the chart's foot and the corner pairs, which stay where they stand. The sheet has three rows: a head row with Order and Lock icons on the left, the handle in the middle and ••• on the right; one sideways-scrolling row of section chips; and Count in · Stop · − bpm +. Every drawer target is 44 px. Every band change is still an op through `send()` → `session.tap` → `apply()` (Lock and unlock stay this phone's own state, as in C22; `gig-state.ts` has no lock op), with C22's 0.5 s hold on band moves (section, Count in, Stop, − +, hand-off name, Hold to unlock). A small `act()` wrapper records a new move for Undo, as C22's `send` did; `send()` itself is unchanged. The ••• menu, Change backup, Hand off and the Order list (Close/Done in its title row, drawn up/down arrows per song) open inside the drawer's body. Open, the landing chip, Undo and a note float just above the drawer instead of growing the bar, so nothing under a held finger moves. Lock keeps the handle; a locked drawer shows only Count in, Stop and Hold to unlock, and offers no Undo (as C22 did). Tap or Enter on the handle toggles it, a touch swipe up or down of 24 px or more opens or closes it, and Escape closes it. Reduced motion gets a 90 ms fade in place of the 160 ms rise, and closing snaps. Theme tokens only. Icons are drawn SVGs in one stroke (handle chevron, Order, Lock, •••, the Order list's up/down), and the landing chip counts down as a tint across the whole pill, both from the Impeccable pass (escalated retry, Nov 30 2026). `StageSet.titles` is back for the Order list. `App.tsx`, `gig-state.ts`, `gig-live.*` and `gig-corners.css` are untouched.
REJECTED: the always-visible four-row InGig panel; auto-opening; hiding the handle when locked; moving, resizing or padding the corner clusters; new gig ops or protocol changes; Live, Access, `main`, force-push. Also rejected while building: the drawer inside the bar's own box (the bar's z-index 3 stacking context would put it under the z-index 4 corner pairs, and it would grow the measured bar); leaving the status line on the bar while the drawer is open (it moved the held control and cancelled the unlock hold, see below).
Ruled out: Starting before band-bar-revert merged (it had merged: HEAD = origin/mls-int-20261113 = 660b874). Stacking 56 px rows (the drawer uses 44 px, 153 px tall in all). Changing hold-to-confirm or the `send()` ops.
DONE MEANS: see "Proof" below. `check:leader-drawer` fails on 660b874 with 14 FAILs, all "no Stage controls handle", while `check:band-chart-room` passes there (exit 0). On this branch both pass. At 360x740 / 390x844 / 412x915 / 430x932, closed: chart 76.2 / 79.1 / 80.8 / 81.1%, handle centred on the bar (0 px off), 4 px above the bar top, over the Scroll pill, between the pairs, pairs 8 px above the bar top and unmoved; open: drawer 153 px = 20.7 / 18.1 / 16.7 / 16.4% of the screen, all 15 controls reachable at 44 px or more, bar and pairs unmoved; tap and swipe open and close at every width with Scroll off and on. Nine of the ten named ops (section, countIn, stop, tempo, reorder, handOff, setBackup, takeOver, undo) go out through `send()` and reach Sam's phone; Lock is phone-local as in C22, proven by the locked drawer (see s4 below). The check now has 218 ok and 0 FAIL. Impeccable ran (init, document, craft floor, detect: 1 finding fixed, then 0), and the Unicode-glyph icons it refuses were redrawn, with three new check cases that were red first. There is no lint script.
SOURCE: Terry t855u Nov 29 2026 2:02 PM ET; t848u–t854u; FABLE-PLAN.md C22, BRIEF-c22.md; PR #106 da2ce97; PR #137 02b9c87; BRIEF-band-bar-revert.md; `src/stage-bar.tsx` (`StageBar`, `InGig`, `send`, `stageMenu`).
NEEDS TERRY: confirm Lock stays phone-local as in C22 (QUESTIONS option a; a band-wide lock op would need its own brief), and the Preview look after merge.
STATUS: Done on `cook/leader-drawer` (escalated retry finished it: Impeccable ran, polish 2e53a67, three green rounds), committed, not pushed (the runner pushes and opens the PR into `mls-int-20261113`).
