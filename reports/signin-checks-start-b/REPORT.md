## HANDOFF
GOAL: The last 11 checks that open the app and never sign in start as a phone that signed in before, and three fake-DOM checks are proven to need nothing. Tests only.
DECIDED: written by Claude Duet as a task inside Claude Duet (Terry, card t1997s9065, Dec 16 9:30 PM ET); the laptop Opus review and the Claude Code Opus merge call stay as usual. Seven checks use `scripts/chrome.ts` and call `returningPhone(site)` from `scripts/app-page.ts` before their first load. Two start their own Chrome (`check:chords`, `check:headers`): they write the same `leadSheetsSignedIn` key, with the value `SEEDED_ID` imported from `scripts/seeded-keys.ts` (never a hand-typed id and never "1", which names no account: src/account.tsx:45), using the `localStorage.setItem` call they already use for the text scale (scripts/check-chords.ts:157, scripts/check-headers.ts:117), before the measured load (:158 / :118; the load at :155 / :115 only gives the origin its storage). `check:teach` mounts `App` in the fake DOM (scripts/check-teach.ts:16) and `check:screens` server-renders it (scripts/check-screens.ts:24): each puts the key in the storage stub it already builds, with the same `SEEDED_ID`. `check:bpm`, `check:learn` and `check:metronome` mount single components, no `App`: run them, change nothing, and say so.
REJECTED: any product change; skipping or deleting a case; a third copy of the seeding logic where the helper can be imported.
Ruled out: `scripts/app-page.ts`, `scripts/chrome.ts`, `scripts/fake-dom.ts` (not yours); the signed-out line in check:screens (scripts/check-screens.ts:120, "Sign in to see your messages.") which is cook signin-flip-links's.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md sections 2.2 to 2.4; `node reports/signin-guest-plan-fable/measure-checks.mjs fallout`.
NEEDS TERRY: none.
Context budget: 200K, reason: 11 files, 14 checks, three runs each.
Changes: none in the product. Checks only.

## RESULT: GREEN for 11 of 11 (10 seeded by Claude Duet; check:chords seeded and verified by CoS on the box, 3/3 PASS, UNPROVEN -> PASS)

Run inside the Claude Duet routine session, Dec 17 2026 ~05:30-06:15 UTC, off `origin/mls-int-20261113` at d3bc86f (brief read at 7a6ffe6). Runs used `npm run check:<name>` with output redirected to the log (`q` not used). Chrome: /usr/bin/google-chrome, headless. No browser run timed out.

## Done and left
Seeded, green before-1 and after-1/2/3, same case count, no title missing: sheet-keyboard-resize, teach-screen, theme-river-chip, theme-river, ux-chords-only, ux-datamuse-fix, ux-theme-tokens, headers, teach, screens.
chords, seeded by CoS on the box (Dec 17, ~1 AM ET): Duet's untouched file was red on 2 of 3 before runs (`logs/chords-before-1.log`, `-2.log`), each after the measurements finished, from the teardown `rmSync(profile, …)` ENOTEMPTY at scripts/check-chords.ts:225 (a cleanup flake, not a check failure). before-3 was green. On the box the untouched file passed (`logs/chords-cos-before-1.log`, exit 0, 1 ok + summary `chords ok: 15584 chords … (240 views)`, 7 measured `rows below` lines, identical to Duet's before-3). CoS then added `import { SEEDED_ID } from "./seeded-keys.ts"` and `localStorage.setItem("leadSheetsSignedIn", ${JSON.stringify(SEEDED_ID)})` right after the text-scale setItem and before the measured load, the same as headers. Three seeded runs (`logs/chords-cos-after-1.log`, `-2`, `-3`): all exit 0, 1 ok + the same summary, 7 measured lines identical to the before run, 0 FAIL, no ENOTEMPTY. No measured position moved (Top rule 1 intact). No assertion touched.
Fake-DOM, unchanged: bpm, learn, metronome (green, 0 `App` lines).

Per moved check, how it is seeded:
- sheet-keyboard-resize, teach-screen, theme-river-chip, theme-river, ux-chords-only, ux-datamuse-fix, ux-theme-tokens: `import { returningPhone } from "./app-page.ts"` and `await returningPhone(site);` on the line right after `openSite(` returns, before any `Page.navigate`. No other change. check-ux-datamuse-fix.ts `window.fetch` stubs left as they are.
- chords (CoS): `import { SEEDED_ID } from "./seeded-keys.ts"` and `localStorage.setItem("leadSheetsSignedIn", SEEDED_ID)` right after the text-scale setItem, before the measured load. Same as headers.
- headers: `import { SEEDED_ID } from "./seeded-keys.ts"` and `localStorage.setItem("leadSheetsSignedIn", SEEDED_ID)` right after the text-scale setItem, before the measured load. No pin moved (shift (a) not hit: 270 views, no overflow).
- teach: storage stub starts with `["leadSheetsSignedIn", SEEDED_ID]`; `drafted()` and the :373 read use `songDraftKey(CHAIN_BREAKER)`; :209 prefix delete unchanged. Host stubs, see Rule flips.
- screens: storage stub starts with `["leadSheetsSignedIn", SEEDED_ID]`; the one `#/messages` / `#/messages/dm_x` case renders with the key removed (see Rule flips).

## Rule flips
No assertion deleted, skipped or loosened; what pass/fail means is unchanged. Shifts (a) and (b) were not hit in any check.
1. scripts/check-teach.ts `Object.assign(globalThis, …)`: added global `addEventListener` / `removeEventListener`, sharing the `windowListeners` map. Reason: "host stub, signed-in start" (App's signed-in hooks call the bare global, src/account.tsx:215, src/share-sync.ts:500). Seeded without the stubs: 0 ok, every scenario FAIL with `no "Scroll settings" button in:` / `no "More" button in:` (`logs/teach-seeded-no-stubs.log`). With them: 60 ok, the base count (`logs/teach-after-1.log`).
2. scripts/check-screens.ts :118-122 (the base :120 case): seeding every route turned both `signed out asks the player to sign in` asserts red (`logs/screens-seeded-all.log`), as the brief foresaw. Per the brief, that one case is left unseeded: the loop removes the key before `render(hash)` and puts it back right after. Both asserts unchanged.

## Counts (ok / FAIL lines per log; "+summary" = the check's one closing `… ok:` line)
| Check | before-1 | after-1 | after-2 | after-3 |
|---|---|---|---|---|
| sheet-keyboard-resize | 8 ok, exit 0 | 8 ok, exit 0 | 8 ok, exit 0 | 8 ok, exit 0 |
| teach-screen | 20 ok +summary, exit 0 | same | same | same |
| theme-river-chip | 137 ok, exit 0 | 137 ok, exit 0 | 137 ok, exit 0 | 137 ok, exit 0 |
| theme-river | 265 ok, exit 0 | 265 ok, exit 0 | 265 ok, exit 0 | 265 ok, exit 0 |
| ux-chords-only | 5 ok, exit 0 | 5 ok, exit 0 | 5 ok, exit 0 | 5 ok, exit 0 |
| ux-datamuse-fix | 4 ok, exit 0 | 4 ok, exit 0 | 4 ok, exit 0 | 4 ok, exit 0 |
| ux-theme-tokens | 9 ok, exit 0 | 9 ok, exit 0 | 9 ok, exit 0 | 9 ok, exit 0 |
| headers | summary (270 views), exit 0 | same | same | same |
| teach | 60 ok +summary, exit 0 | same | same | same |
| screens | summary (16 routes), exit 0 | same | same | same |
| chords | Duet: 1 ok, exit 1 (teardown); before-2 exit 1; before-3 1 ok +summary, exit 0. CoS before-1 (untouched, box): 1 ok +summary, exit 0 | CoS after-1: 1 ok +summary, exit 0 | CoS after-2: same | CoS after-3: same |
| bpm (unchanged) | 54 ok, exit 0 (`logs/bpm-1.log`) | | | |
| learn (unchanged) | 172 ok, 8 "pending until l1/l5" FAIL lines, exit 0 (`logs/learn-1.log`) | | | |
| metronome (unchanged) | "metronome checks passed", exit 0 (`logs/metronome-1.log`) | | | |

Case titles (node -e over ok/FAIL/summary lines, numbers masked, before-1 vs each after): 0 missing in all 10 seeded checks.

Bites:
- teach: one `// BITE-THROWAWAY` line `store.set(songDraftKey(CHAIN_BREAKER), "{}")` right before the `!drafted()` assert (base :243) → exactly that case FAIL (`a discarded take opens no sheet and leaves no draft`), exit 1. Reverted right after (`logs/teach-bite.log`).
- screens: server-rendered `#/songs` with and without the key, by a scratch script outside the repo (`logs/screens-bite.log`): without → "Guest" and "Sign in to add songs" present; with → both gone, markup differs (6214 vs 6201 chars).

Seed grep (one line per file): `grep -cE 'returningPhone\(site\)|leadSheetsSignedIn", \$\{JSON.stringify\(SEEDED_ID|\["leadSheetsSignedIn", SEEDED_ID\]'` → 1 in each of the 10 seeded files, 1 in check-chords.ts after the CoS seed.
`App` grep: `grep -nE '\bApp\b' scripts/check-bpm.ts scripts/check-learn.ts scripts/check-metronome.ts` → 0 lines (`logs/fake-dom-app-grep.log`).

## Files
Edited: scripts/check-sheet-keyboard-resize.ts, check-teach-screen.ts, check-theme-river-chip.ts, check-theme-river.ts, check-ux-chords-only.ts, check-ux-datamuse-fix.ts, check-ux-theme-tokens.ts, check-headers.ts, check-teach.ts, check-screens.ts. Edited by CoS: scripts/check-chords.ts (seed, 2 lines). CoS logs: logs/chords-cos-before-1.log, chords-cos-after-1/2/3.log. Created: reports/signin-checks-start-b/ (REPORT.md, logs/).
`git diff --name-only origin/mls-int-20261113...HEAD`: all 11 Owned scripts and reports/signin-checks-start-b/ only.

BITE-THROWAWAY search: `node -e` over every file in scripts/ counting lines with BITE-THROWAWAY.
BITE-THROWAWAY lines in scripts/: 0

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| 11 checks seeded | seed grep: 1 in each of 11 files (chords seeded by CoS) | PASS (11) | REPORT |
| each green before and after, same case count | counts table, 0 titles missing | PASS (10) | reports/signin-checks-start-b/logs/<name>-before-1.log, -after-1/2/3.log |
| three fake-DOM checks need nothing | bpm, learn, metronome green; `App` grep 0 lines | PASS | logs/bpm-1.log, learn-1.log, metronome-1.log, fake-dom-app-grep.log |
| chords positions unchanged | seeded: 3/3 PASS, 15584 chords / 240 views as base, 7 measured lines identical to before | PASS | logs/chords-cos-before-1.log, chords-cos-after-1/2/3.log |
| teach host stubs needed and enough | seeded without stubs 0 ok; with stubs 60 ok = base; bite red | PASS | logs/teach-seeded-no-stubs.log, teach-after-1.log, teach-bite.log |
| screens seed bites | markup with vs without key differs | PASS | logs/screens-bite.log, screens-seeded-all.log |
| product untouched | git diff --name-only lists only the 11 Owned scripts + reports/signin-checks-start-b/ | PASS | REPORT |
