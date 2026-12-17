/pstack:poteto-mode

## HANDOFF
GOAL: The last 11 checks that open the app and never sign in start as a phone that signed in before, and three fake-DOM checks are proven to need nothing. Tests only.
DECIDED: Neon gemini-4-neon-high per MODEL-RULES.md (AGY-TRIAL-ALLOW cook/signin-checks-start-b); Antigravity Opus reviews in one pass; Claude Code Opus makes the merge call. Seven checks use `scripts/chrome.ts` and call `returningPhone(site)` from `scripts/app-page.ts` before their first load. Two start their own Chrome (`check:chords`, `check:headers`): they write the same `leadSheetsSignedIn` key with the `localStorage.setItem` call they already use for the text scale (scripts/check-chords.ts:157, scripts/check-headers.ts:117), before the measured load (:158 / :118; the load at :155 / :115 only gives the origin its storage). `check:teach` mounts `App` in the fake DOM (scripts/check-teach.ts:16) and `check:screens` server-renders it (scripts/check-screens.ts:24): each puts the key in the storage stub it already builds. `check:bpm`, `check:learn` and `check:metronome` mount single components, no `App`: run them, change nothing, and say so.
REJECTED: any product change; skipping or deleting a case; a third copy of the seeding logic where the helper can be imported.
Ruled out: `scripts/app-page.ts`, `scripts/chrome.ts`, `scripts/fake-dom.ts` (not yours); the signed-out line in check:screens (scripts/check-screens.ts:120, "Sign in to see your messages.") which is cook signin-flip-links's.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md sections 2.2 to 2.4; `node reports/signin-guest-plan-fable/measure-checks.mjs fallout`.
NEEDS TERRY: none.
Context budget: 200K, reason: 11 files, 14 checks, three runs each.
Changes: none in the product. Checks only.

## Owned files
scripts/check-sheet-keyboard-resize.ts, scripts/check-teach-screen.ts, scripts/check-theme-river-chip.ts, scripts/check-theme-river.ts, scripts/check-ux-chords-only.ts, scripts/check-ux-datamuse-fix.ts, scripts/check-ux-theme-tokens.ts, scripts/check-chords.ts, scripts/check-headers.ts, scripts/check-teach.ts, scripts/check-screens.ts. (11 files: each gets the same few lines. No package.json line.)

## Rule flips
None are planned. Where each opens the app, at 7d0148b (unchanged since 106e0cd): check-sheet-keyboard-resize.ts:7, check-teach-screen.ts:3, check-theme-river-chip.ts:9, check-theme-river.ts:4, check-ux-chords-only.ts:10, check-ux-datamuse-fix.ts:6, check-ux-theme-tokens.ts:4 (import lines; put the one `returningPhone(site)` call right after each first `openSite(` returns, before its first `Page.navigate`), check-chords.ts:53 (its own Chrome), check-headers.ts:41, check-teach.ts:16, check-screens.ts:24 (its storage stub starts at :48). `check:chords` guards Top rule 1 (chords over their syllable): a returning phone shows the same sheet, so no measured position may move; if one does, stop with REPIN-NEEDED, do not re-pin. check-screens.ts:120 stays as it is in this cook: a returning phone on `#/messages` with no network still shows the signed-in Messages shell, so if :120 turns red, seed only the routes that do not test the signed-out line and leave that one case unseeded. check-ux-datamuse-fix.ts:103-104 stub `window.fetch` for a setlist-code render only; leave them. check-teach.ts:130 (`drafted()`) and :373 read the signed-out draft key; with the seed the app writes the draft under the seeded id (src/storage.ts:1334), so both lines read it through `songDraftKey` from `scripts/seeded-keys.ts` (cook signin-checks-helpers) with the id seeded at the stub, plan 2.3 reason 2; :209 deletes by prefix and stays. check-teach.ts host stubs (allowed, harness only): with the mark seeded, App's signed-in hooks call a bare global `addEventListener` (src/account.tsx:215, src/share-sync.ts:500) that Node lacks, so React unmounts App (the PR 264 edc171c class). Add `addEventListener` and `removeEventListener` to the `Object.assign(globalThis, …)` block at check-teach.ts:67-95, sharing the `windowListeners` map, and nothing else; log it under Rule flips as "host stub, signed-in start". Show one seeded run without the stubs (the "no … button" failure) and one with them (same case count as base). A moved check that goes red only on a new page error from a signed-in hook: print the error and stop with REPIN-NEEDED reason "signed-in hook"; do not re-pin. Bite: one throwaway run that keeps the draft shows the `!drafted()` assert at :243 red. The three known differences of a returning phone (plan 2.3) are the only reasons a wait or assert may change, that line only, logged under Rule flips. Anything else red: `REPIN-NEEDED <check>:<line> <reason>` and stop.

## Required test cases
- Each of the 11 is green before and after, 3 runs, same case count (table in REPORT). On the laptop `check:chords`, `check:headers` and the theme checks run with Edge; if your before run on the start head (taken before any edit) shows the same red, show that log and mark it UNPROVEN for CI, not FAIL.
- `check:bpm`, `check:learn`, `check:metronome`: one green run each and the grep that shows no `App` import.
### Tests the reviewer will expect
- Bite proof: for `check:screens`, show the server-rendered markup with and without the key for one route.
- Chords: the 6 text sizes still measured (same count of `ok` lines as base).
- UI widths, light and dark: does not apply, no screen changes.

## Evidence checklist
| Objective | One proof |
|---|---|
| 11 checks seeded | grep of the seed per file, in REPORT |
| each green before and after, same case count | `npm run check:<name> *> reports/signin-checks-start-b/logs/<name>-<before|after>-<n>.log` x3 each (use `q -l` instead only if `q` runs in your shell; say which); counts table |
| three fake-DOM checks need nothing | their green runs and the `App` grep (0 lines) |
| chords positions unchanged | `check:chords` ok-line count equal to base |
| product untouched | git does not run in this sandbox: REPORT lists every file you created or edited (only the Owned files and reports/signin-checks-start-b/); the Opus review runs `git diff --name-only origin/mls-int-20261113...cook/signin-checks-start-b` after the harness commit |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/signin-checks-start-b worktree off origin/mls-int-20261113, after signin-checks-helpers has merged. This cook runs in the agy sandbox: only this worktree is readable and writable, git and commits do not run; npm run and node only. Open only what this job needs. Never push, deploy, run wrangler, or touch Live, main, Brian's repo or Cloudflare Access. No secrets. No edit under src/, worker/ or functions/. Existing checks (Terry t1991u, this batch only): you may edit the check files this brief names, but never delete, skip, loosen or weaken any existing assertion or change what pass/fail means; every changed assertion goes in REPORT with a reason. A throwaway bite edit is allowed only for a bite run, reverted before you commit, and logged as a bite. Metronome sound during check runs is allowed for this batch (Terry, t1987u, Dec 16 5:20 PM ET: "Let it play. I can turn the volume down"). Any red check outside the Rule flips note: `REPIN-NEEDED <check>:<line> <reason>` in REPORT and stop. Named checks only, one at a time, each run's full output saved under reports/signin-checks-start-b/logs/. Report: reports/signin-checks-start-b/REPORT.md, and the same text in .cook-report.md at the worktree root (the harness reads that copy). docs/cooks/signin-checks-start-b.md in the repo can be an older draft; this prompt wins wherever they differ.
