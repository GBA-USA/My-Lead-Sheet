## HANDOFF
GOAL: After Reload with another account signed in, Plan gig opens straight to that account's screen. It never flashes "You're signed in as someone else in another tab. Reload to continue."
DECIDED: Fix in app code. PlanGig must not choose "stale" while the launch /api/me (useAccount `checking`) is still pending. Opus high.
REJECTED: Editing the existing case in scripts/check-gig-plan-record.ts (its expectation is right). Holding the whole band-plan route on `!checking` in App.tsx (a hung launch read would wait forever).
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF and ends with the evidence table.
SOURCE (ad69bcd, Dec 11): /workspace/process-decisions/2026-12-11-gig-plan-record-base-red.md; src/account.tsx:60-84; src/App.tsx:84 and :407; src/plan-gig.tsx:28-30 PlanGigScreen, :48 PlanGig, the load effect (~:75-90), :158 stale screen.
NEEDS TERRY: none
Ruled out: changing any existing case or expected text in a check; re-measuring pins on Windows.
Decisions locked (planning grill): none needed
Context budget: 200K
Changes: none (no button, route or selector moves or goes; Plan gig shows Loading a moment longer while the launch check runs).

# plan-gig-reload-race: no stale-tab flash after Reload

Branch `cook/plan-gig-reload-race`, base `origin/mls-int-20261113` = ad69bcd. Laptop (Windows) cook, one session.
Never pushed. No deploy, no wrangler, no Live, no main.

Commits:
- `cab3e56` check:gig-plan-record: the new case (red by name at ad69bcd) plus two guard cases.
- `381285c` the fix in `src/plan-gig.tsx` and one prop on `src/App.tsx:407`.
- the commit that adds this report and FIX-PROOF.txt.

## Cause

After a Reload, `useAccount` (`src/account.tsx:60-84`) names the account from the `leadSheetsSignedIn` mark (Sam) until
its launch `/api/me` answers, and App keys `PlanGigScreen` by that owner (`src/App.tsx:407`). PlanGig's own load effect
asks `/api/me` too (`src/plan-gig.tsx:80`). When PlanGig's three reads beat the launch read, it saw Dana while `me` was
Sam and set `loaded = "stale"`, so the stale-tab words showed until the launch answer re-keyed the screen for Dana. The
existing case "Send to band with a session for another account ..." reads the plan screen as soon as it stops saying
Loading, so it caught the flash on a slow launch read (the base red in the source note).

## Fix

- `src/plan-gig.tsx`: `PlanProps` gets `checking` (the app's launch `/api/me` still out). PlanGig keeps "Loading…"
  while its read ended `stale` and `checking` is true. When the launch read answers with the other account, App re-keys
  the screen and it opens on that account (Dana: "Only a band admin can do that."). When it answers with the same
  account or fails (offline, `checking` false), the stale words and Reload show as before. A launch read that never
  answers (`api()` has no limit) stops holding after `READ_TIMEOUT_MS` (15 s, the read limit from `src/within.ts`), so
  the screen ends in the stale words and Reload, never Loading forever. No form is built from Sam's drafts in any of
  these states; the stale decision itself is unchanged.
- `src/App.tsx:407`: `checking={checking}` added on the existing line. App.tsx is 459 lines at the start head and 459
  now.

## New cases (scripts/check-gig-plan-record.ts, new cases only; no existing case or text changed)

A second `Page.addScriptToEvaluateOnNewDocument` shim, gated on `sessionStorage.__launchMe`, shapes the launch
`/api/me` of the next document (the one asked with no abort signal; a screen's own `read()` always carries one):
"hold" keeps it until `__releaseMe()`, "fail" rejects it as with no signal. It also counts the answered reads of
`/api/bands/open`, `/api/bands/library` and `/api/me`, and samples the plan screen's text every 50 ms from document
start. The shim is removed after the three cases.

1. "Reload with another account signed in, the launch check still out: Plan gig shows Loading, then that account's
   screen, never the stale-tab words" (the brief's red case). Sam on the plan screen, Dana's cookie put in, Reload with
   the launch read held. Waits for PlanGig's own three reads to answer, then 1 s more: the screen says Loading. Releases
   the launch read, waits for "Only a band admin can do that.", and asserts no 50 ms sample held the stale words or
   Sam's form. Then Dana's screen fits uncovered at 360, 390, 768, 1024 and 1280.
   Red at ad69bcd: `FAIL ... Loading while the launch check is out (Plan gigYou're signed in as someone else in another
   tab. Reload to continue.ReloadBack to the band)`.
2. "... the launch check offline: Plan gig ends in the stale-tab words and Reload". Green before and after.
3. "... the launch check hung: Plan gig ends in the stale-tab words and Reload, not Loading forever", plus the words,
   Reload and Back to the band fit uncovered at 360, 390, 768, 1024 and 1280. Green before and after (before: at once;
   after: once the 15 s bound passes).

## Notes

- `pstack:poteto-mode`: the brief asks to load it first; the Skill tool refused it ("cannot be used with Skill tool due
  to disable-model-invocation ... reserved for explicit user invocation"). I worked the brief directly.
- The source note `/workspace/process-decisions/2026-12-11-gig-plan-record-base-red.md` is a box path; it is not on
  this laptop, so I worked from the code lines the brief names.
- The worktree had no `node_modules`; I ran `npm ci` (no package.json or lockfile change). The first `npm run build`
  failed with "'tsc' is not recognized" before that install; every build after it exited 0.
- package.json has no `lint` script (only `check:lint-watch` and `lint:report`), so the goal's lint step does not apply.
- Screens: the brief lists 360/390, 768/1024 and 1280; the new cases measure exactly those five widths.

## QUESTIONS

none

## Evidence

All runs on the fix head `381285c` (Windows laptop, Edge as `CHROME`), through `q`; logs under
`cooks\runs\My-Lead-Sheet_plan-gig-reload-race_20261211-212647\tool-logs`. Detail in FIX-PROOF.txt.

| Objective | One proof | Result |
|---|---|---|
| no flash | check:gig-plan-record new case, then 8 of 8 runs exit 0 (4 at once, twice) | Red at ad69bcd by name (`gpr-base`, exit=1, 1 failed: the new case). Green on the fix (`gpr-fix` exit=0). 8 of 8 exit=0, 16 ok / 0 FAIL each: `gpr-r1-1..4` (21:36, 4 at once), `gpr-r2-1..4` (21:38, 4 at once) |
| stale tab still works | check:import-setlist (line ~1036 case) exit 0 | `import-setlist` exit=0, 34 ok / 0 FAIL; "a tab not reloaded after Terry/Mike ... Plan a gig says so and offers Reload" both ok |
| repo guards (EC-107) | check:metronome-start, check:p5-cleanup exit 0 | `metronome-start` exit=0; `p5-cleanup` exit=0 |
| nothing else moved | check:unsaved-edit-guard, check:routes exit 0 | `unsaved-edit-guard` exit=0; `routes` exit=0 |
| build | npm run build | `build-final` exit=0 at 381285c |
| App.tsx no longer | line count | 459 at ad69bcd, 459 now |
