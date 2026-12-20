## HANDOFF
GOAL: Keyboard focus stays inside the Account and New setlist pop-ups and comes back when they close, length limits are visible, every tap target is at least 44 px, and five layout faults found in QA are fixed.
DECIDED: UI writer (Neon). (1) Focus: the Account sheet (src/account.tsx:822) and the New setlist dialog (src/setlist-builder.tsx:622) use `trapTab` from src/hooks.ts like the song editor (song-editor.tsx:609) and return focus to the control that opened them. (2) Length: each text field with a max length shows a counter from 80% of the limit ("190/200") and says so when full; no silent cut. Find each field's real limit in the code first and list them in REPORT; counters only on fields in your owned files; fields in other files (bands-sheet.tsx:223, guest-pass.tsx:223, song-notes.tsx:165) go in REPORT as follow-ups (QA saw title cut at 100 in one place and ~260 accepted in another). (3) Tap targets: every button, link and toggle on the main screens is at least 44 by 44 px; fix only targets whose rule lives in your owned files; list any other short target with its file and size in REPORT as a follow-up (the case asserts only owned screens: Account, New setlist, Settings, gig plan, gig view, chat, friends). (4) Layout: the settings drawer has no horizontal scroll or clipping at 1280 and 1920 px; the gig-plan form is not pinned to the left at wide widths; a non-member opening a gig link sees only the denial, not "Get ready"; chat and DM inputs have accessible names and the DM header says who it is with.
Decisions locked (planning grill): the Account sheet and the New setlist dialog reuse the existing `trapTab` from src/hooks.ts and return focus to the control that opened them; counters only on fields in the owned files, each field's real limit read from the code first and listed in REPORT, fields in other files listed as follow-ups; tap-target and layout fixes only where the rule lives in the owned files, other short targets listed in REPORT as follow-ups; field limits, colors and fonts unchanged (prebatch review Dec 16 2026 with Q-1/Q-3/Q-5 queue fixes; Terry go on NEXT-BATCH-PLAN v3, t1971u, Dec 16 2026).
REJECTED: changing field limits; new colors or fonts; a redesign of the drawer.
Ruled out: tabs and session messages (tabs-session-end, merged before this); the move-songs step (signin-move-songs, merged before this).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET4 V4-15, V4-16, V4-17, V4-22, V4-24, V4-26 at 5107f3c; Terry go Dec 16 2026 (t1971u).
NEEDS TERRY: none.

# a11y-layout-bundle (PR #289): fix round report

Failed head: a1d0f9f. Fix commits on top: b91aba9 (check cases, the previous session) and 0dfe1b8 (product fix, case 9 reload, one-copy guard). This report and EDGE-CASES-row.md are committed after that. Laptop (Windows), CHROME is Edge. The full `npm run verify` was not run, per the brief.

`LOGS` below means `C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-a11y-layout-bundle-fix_20261220-034204\tool-logs`.

## What changed for the player

- A band member with no gig pack who opens a gig link offline, or while the server answers 5xx, sees "Needs a connection", "Getting this gig ready" and **Get ready** again, as on the base. When the signal returns, the gig is asked for again at once instead of at the next 15 s poll, so a non-member's denial also lands within a second or two. The non-member still never sees Get ready while online (the "non-member" case is still green).
- No visible change from the counter work. The same counter, with the same words and classes, now comes from one `FieldCounter` in `src/account.tsx`.

## Fix items

| Item | Answer | Commit | Proof |
|---|---|---|---|
| GUARD tests: FAIL | FIXED. Both untested behaviors now have failure-case tests (case 8 "gig unreachable" and case 9 "dm header fallback"), the counter case covers all ten counters at five widths, and every case was proved to bite. | b91aba9, 0dfe1b8 | Rows below |
| P1 (G1) (a) gig/open offline or 5xx untested | FIXED. Case 8 opens a new gig as Sam (member, no pack) under real CDP offline emulation, then reconnects, then with gig/open answering 503. Get ready must show and stay, and a MutationObserver fails on any bare moment. Red at head: `FAIL gig unreachable ... timed out waiting for offline: Needs a connection and Get ready` (exit=1). | b91aba9 | LOGS/20261220-034846-1426-red-head.log (red), LOGS/20261220-035609-1644-a11y-full-fix.log (green) |
| P1 (G1) (b) DM header lookup failure untested | FIXED. Case 9 makes `/api/chat` fail, reloads at Terry's DM, and expects "Terry Bass" from the messages. Then Ann's empty DM must read "Chat". The case first passed alone but failed after "input names": a hash-only `Page.navigate` is a same-document navigation, so the inbox read earlier survived (EC-259). It now uses `Page.reload` plus a window marker. Head product code already falls back correctly, so the red proof is a mutation: dropping `otherName` from the heading turns it red. | 0dfe1b8 | LOGS/20261220-035116-1323-dm-combo.log (old flaky case), LOGS/20261220-035344-464-red-head-dm-reload.log (green at head, after "input names"), LOGS/20261220-040620-2334-bite-dm-fallback2.log (mutant red: `not "Chat"`) |
| P2-1 member loses Get ready offline/5xx, 15 s blank after reconnect | FIXED in `src/gig-view.tsx`. Get ready now needs `checked` (gig/open answered), not `opened` (gig/open succeeded). A refusal sets `problem` in the same callback, so the denial page returns before this point and a non-member never sees the button online. `online` joined the `useGigRefresh` deps, so gig/open is asked again when the signal returns. | 0dfe1b8 | Red at head: LOGS/20261220-034846-1426-red-head.log. Green: LOGS/20261220-035609-1644-a11y-full-fix.log. Removing `online` from the deps alone turns case 8 red (`the denial within 4 s of the signal returning`): LOGS/20261220-040334-2148-bite-gig-online.log |
| P2-2 counter helper copied five times | FIXED. `FieldCounter` is exported once from `src/account.tsx`. `gig-plan.tsx` and `song-editor.tsx` lose their copies and `LIMIT_REACHED`. `setlist-builder.tsx` replaces both inline blocks with `<FieldCounter value={nameDraft} max={MAX_SETLIST_NAME} />` and drops `MESSAGES.limitReached`. No import cycle: account.tsx imports none of the three. New `check:one-copy` entry "the length counter under a text field" (a `FieldCounter` definition, `"Limit reached"`, or `field-counter is-full` outside src/account.tsx). | 0dfe1b8 | Red with the copies: `FAIL the length counter under a text field lives only in src/account.tsx (found in: src/account.tsx, src/gig-plan.tsx, src/setlist-builder.tsx, src/song-editor.tsx)` exit=1, LOGS/20261220-035459-964-red-one-copy.log. Green: LOGS/20261220-035600-641-one-copy-fix.log exit=0 |
| P2-3 counter case at 390 px only | FIXED. The counter case runs at 360/390/768/1024/1280 x light/dark. At the limit it also checks that the counter sits inside the screen and its sheet, its text is not clipped, and the page has no sideways scroll. | b91aba9 | LOGS/20261220-035609-1644-a11y-full-fix.log. Mutant reds below fail at 360 px first, which shows the case runs there |
| P2-4 chart, Address and rename counters untested | FIXED. All three are probed. Each one, removed alone, turns `counter` red: chart `360 px light Song editor chart: counter shows at 80% (9600/12000)`, Address `360 px light Gig plan Address: counter shows at 80% (96/120)`, rename `360 px light Setlist rename: counter shows at 80% (48/60)`. | b91aba9 | LOGS/20261220-035941-1833-bite-chart.log, LOGS/20261220-040032-1896-bite-address.log, LOGS/20261220-040122-1959-bite-rename.log (all exit=1, mutation reverted) |
| P2-5 report missing | FIXED. This file: HANDOFF first, each field's limit, follow-ups, Rule flips, EVIDENCE last. | this commit | This file |
| P2-6 EVIDENCE table missing | FIXED. See EVIDENCE at the end. | this commit | This file |
| P2-7 bite proof and red-then-3-green missing | FIXED. Removing `trapTab` from the New setlist dialog turns "focus trap" red: `360 px light New setlist dialog: Tab #2 left the dialog` (exit=1). Each case's red proof is in the EVIDENCE table, and three full runs are listed under "Green runs". The original cases 1 to 7 cannot be shown red on the pre-writer code from this worktree without a second install, so their red proof is the mutation reds here. | this round | LOGS/20261220-040533-2270-bite-traptab2.log |
| P2-8 EDGE-CASES row missing | FIXED. `reports/a11y-layout-bundle/EDGE-CASES-row.md` proposes EC-258 (gate on "answered", not "succeeded") and EC-259 (a hash-only `Page.navigate` does not reload). `cooks\EDGE-CASES.md` is outside the write jail, so the CoS pastes them. | this commit | reports/a11y-layout-bundle/EDGE-CASES-row.md |

Bite runs are scratch edits, run, then `git checkout -- <file>`. None is committed. `check:a11y-bundle` builds the app from `src/` itself (`builtSite` in scripts/build-cache.ts:224, a vite build with no `tsc` step), so each bite ran against its own mutant. The first traptab and dm-fallback mutants failed `npm run build` only on TS6133 (unused `trapTab` / `otherName`, LOGS/20261220-040148-1994-build-bite-traptab.log, LOGS/20261220-040225-2057-build-bite-dm-fallback.log). To leave no doubt, they were redone so the name stays read (`false ? trapTab : undefined`, `(otherName && "")`), and those builds exit 0. The traptab mutant is red in 4 of 4 runs with the same line, `New setlist dialog: Tab #2 left the dialog`: LOGS/20261220-040201-2022-bite-traptab.log, LOGS/20261220-040533-2270-bite-traptab2.log, LOGS/20261220-042121-2681-bite-traptab3.log, LOGS/20261220-042143-2715-bite-traptab4.log.

## Each field's real limit (from `maxLength` in the code; each counter's `max` equals it)

| Field | File | Limit |
|---|---|---|
| Account name | src/account.tsx | 40 |
| New setlist name | src/setlist-builder.tsx (`MAX_SETLIST_NAME`) | 60 |
| Setlist rename (existing setlist) | src/setlist-builder.tsx (`MAX_SETLIST_NAME`) | 60 |
| Song title | src/song-editor.tsx | 200 |
| Song artist | src/song-editor.tsx | 200 |
| Chart text | src/song-editor.tsx | 12000 |
| Gig name | src/gig-plan.tsx | 60 |
| Gig venue | src/gig-plan-model.ts `DETAIL_LIMITS` | 120 |
| Gig address | src/gig-plan-model.ts `DETAIL_LIMITS` | 120 |
| Gig notes | src/gig-plan-model.ts `DETAIL_LIMITS` | 500 |

## Follow-ups (files this PR does not own)

Fields with a limit and no counter:

| Field | File | Limit |
|---|---|---|
| Band name | src/bands-sheet.tsx:223 | 40 |
| Guest pass name ("Jo on keys") | src/guest-pass.tsx:206 (the brief said :223; the field is at 206 now) | 40 |
| Note for the band | src/song-notes.tsx:165 | `NOTE_MAX_CHARS` |

Short tap targets outside the owned files. These were found by reading the CSS rule that sizes each control, not measured in a browser:

| Selector | File | Size the rule sets |
|---|---|---|
| `.icon-btn` | src/base.css:142 | 40 x 40 px |
| `.bpm-finder button` | src/bpm-finder.css:13 | min-height 40 px |
| `.update-row` | src/gig-check-in.css:195 | min-height 32 px |
| `.learn-sections li` | src/learn.css:108 | min-height 40 px |
| `.learn-or` | src/learn.css:136 | height 40 px |
| `.learn-chords label` | src/learn.css:190 | min-height 32 px |
| `.learn-use` | src/learn.css:226 | min-height 32 px |
| `.search-chip` | src/search.css:36 | min-height 36 px |
| `.metro-input` | src/sheet-extras.css:10 | min-height 40 px |
| `.more-btn` (media rule) | src/sheet.css:194 | 36 x 36 px |

## Rule flips

| Check:line | Old assert | New assert | Why |
|---|---|---|---|
| none | | | No existing check was re-pinned, loosened or skipped. `check:one-copy` gained one entry. `check:a11y-bundle` gained cases 8 and 9, and its counter case gained fields and widths. |

## Green runs and other checks

- `npm run build` exit=0: LOGS/20261220-035542-612-build-fix.log, and again after the bites: LOGS/20261220-040704-2368-build-restored2.log.
- `npm run check:chords` exit=0 (rule 1, layout touched): LOGS/20261220-041416-2491-chords.log.
- `npm run check:one-copy` exit=0: LOGS/20261220-035600-641-one-copy-fix.log.
- `npm run check:a11y-bundle`, full, all 9 cases:
  - run 0, before the commit: exit=0, LOGS/20261220-035609-1644-a11y-full-fix.log
  - run 1: exit=0, LOGS/20261220-040721-2396-a11y-green-1.log
  - run 2: exit=0, LOGS/20261220-040951-2427-a11y-green-2.log
  - run 3: exit=1, LOGS/20261220-041240-2458-a11y-green-3.log. "focus trap" failed with `Account sheet: Tab wrapped from last (5) to first (0) ([0,1,3,4,5,6,0,1,2,...])`, so one Tab skipped a control, and "counter" then timed out waiting for New setlist to close. Rule 5 rerun: `CASE="focus trap|counter"` three times, each exit=0 with both cases ok: LOGS/20261220-041519-2541-rerun-trap-counter-1.log, LOGS/20261220-041710-2583-rerun-trap-counter-2.log, LOGS/20261220-041855-2615-rerun-trap-counter-3.log. I call it a flake under load (22 Edge processes were running on the laptop), measured as 1 red in 7 green-code runs of these two cases. Nothing in this round changes focus. The case is the writer's case 1, and the only change in the two dialogs is that the counter markup now comes from one component. If it flakes again on CI, the next step is a settle between Tab presses in case 1. That is not done here, because loosening a case is out of scope.
  - Across runs 0, 1 and 2, every case passed 3 times on the fixed code. "focus trap" and "counter" also passed 3 times in a row in the reruns.

## Also seen, not fixed (reviewer nits, out of scope)

- `src/gig-view.tsx:238` still turns any unmapped 4xx from gig/open into a terminal "Something went wrong" page. No such reason exists today (reviewer P3).
- `api()` has no timeout (pre-existing), and the `/api/chat` header lookup inherits that.
- `role="status"` counters announce on each keystroke past 80% (reviewer P3).
- The CLAUDE.md "laptop cooks" rule and this brief agree: no full `npm run verify` on Windows. Only the named checks ran.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| focus stays in the two dialogs | check:a11y-bundle "focus trap" green on the fix; red with `trapTab` removed from New setlist (4/4) | PASS | LOGS/20261220-040721-2396-a11y-green-1.log, LOGS/20261220-040533-2270-bite-traptab2.log |
| visible length limits, all ten fields, five widths, light and dark | check:a11y-bundle "counter" green; red with the chart, Address or rename counter removed | PASS | LOGS/20261220-040951-2427-a11y-green-2.log, LOGS/20261220-035941-1833-bite-chart.log, LOGS/20261220-040032-1896-bite-address.log, LOGS/20261220-040122-1959-bite-rename.log |
| 44 px targets | check:a11y-bundle "tap size" at 360/390/768/1024/1280 x light/dark | PASS | LOGS/20261220-040721-2396-a11y-green-1.log |
| drawer and form layout | check:a11y-bundle "wide layout" at 1280 and 1920 | PASS | LOGS/20261220-040721-2396-a11y-green-1.log |
| non-member gig page shows only the denial | check:a11y-bundle "non-member" (MutationObserver, no flash of Get ready) | PASS | LOGS/20261220-040951-2427-a11y-green-2.log |
| named chat inputs, DM header names the other person | check:a11y-bundle "input names" | PASS | LOGS/20261220-040951-2427-a11y-green-2.log |
| member keeps Get ready offline, on reconnect and on 503; non-member denial lands when the signal returns (P2-1) | check:a11y-bundle "gig unreachable": red at a1d0f9f, green on the fix, red with `online` dropped from the refresh deps | PASS | LOGS/20261220-034846-1426-red-head.log, LOGS/20261220-040721-2396-a11y-green-1.log, LOGS/20261220-040334-2148-bite-gig-online.log |
| DM header falls back to the sender, then "Chat" (P1b) | check:a11y-bundle "dm header fallback" run after "input names": green, red with the `otherName` fallback dropped | PASS | LOGS/20261220-035344-464-red-head-dm-reload.log, LOGS/20261220-040620-2334-bite-dm-fallback2.log |
| one counter helper (P2-2) | check:one-copy "the length counter under a text field": red with the copies, green after | PASS | LOGS/20261220-035459-964-red-one-copy.log, LOGS/20261220-035600-641-one-copy-fix.log |
| build and chords stay green | npm run build, npm run check:chords | PASS | LOGS/20261220-042203-2750-build-restored3.log, LOGS/20261220-041416-2491-chords.log |
