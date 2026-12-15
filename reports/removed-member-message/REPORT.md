## HANDOFF
GOAL: A removed member opening an old invite is told the truth (removed, ask for a new link), and Reset link asks before it breaks the band's current link.
DECIDED: Opus high. worker/room-members.ts join (:132): removed member with an older code throws a new refusal code-removed (410). Add it to CODE_REFUSED (src/code-link.ts:22) as "You were removed from this band. Ask an admin for a new link." and to worker/codes.ts HEADLINE (:163) as "You were removed from this band". worker/codes.ts: a stopped band invite (kind band) gets the headline "This link was reset"; every other kind keeps "This code was stopped" (:184-185). worker/refused.ts ROOM_REFUSALS gets one entry "code-removed": 410 on the line after "code-stopped": 410 (refused.ts:21), not at the end of the map (open PR 250 appends there), so the refusal types and returns 410. Reset link (src/band-page.tsx:558) opens a Yes/Cancel ask: "Reset the link? The old link and QR stop working."
REJECTED: per-person re-invite (needs a decision, F14); changing who may rejoin.
Ruled out: guest pass headlines (GUEST_HEADLINE) unchanged; band-page.tsx beyond the Reset button.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET3 V3-8 (lane 1 R9/N3/N9, lane 2 A-4, board P2c): room-members.ts:127-132 reuses code-stopped; code-link.ts:26; codes.ts:163-185; band-page.tsx:558 (/workspace/groovist-qa-2026-12-14/VET3.md), re-read at your start head.
NEEDS TERRY: none. Terry go Dec 14 2026 6:32 AM ET (pt1867u, "fix the twelve that you verified").
Context budget: 200K. One slice; if it needs more, split it.
Changes: new refusal code-removed and its words; Reset link gains a confirm ("Reset the link?").

# removed-member-message: REPORT

Branch `cook/removed-member-message`, worktree `wt-mls-removed-member-message`, started at 9e90d3c (= origin/mls-int-20261113 at start).
Commits: `cf18263` (the new check alone, red on the old code), `a0254c9` (the fix plus the MAY-RE-PIN rule flips), then this paperwork commit.
Nothing pushed, deployed or run against Live; no wrangler.

## What changed

| File | Change |
|---|---|
| worker/room-members.ts:135 (join) | A removed player with a code made before the removal now gets `refused("code-removed")` (was `code-stopped`). Who may rejoin is unchanged: same `code.madeAt <= me.changed_at` test. |
| worker/refused.ts:22 | `"code-removed": 410` on the line after `"code-stopped": 410`, not at the end of the map. |
| src/code-link.ts:28 | `CODE_REFUSED["code-removed"]` = "You were removed from this band. Ask an admin for a new link." The bands sheet's `MESSAGES` spreads `CODE_REFUSED`, so the app shows it with no other change. |
| worker/codes.ts:168-174, 207-209 | `HEADLINE["code-removed"]` = "You were removed from this band" (the map is typed over every refusal). New `BAND_HEADLINE` map, beside `GUEST_HEADLINE`, holds `"code-stopped": "This link was reset"` for kind `band`. `codeLanding` reads the kind once and picks guest, then band, then the general headline. Every other kind keeps "This code was stopped". `whyLine` needed no edit: a stopped code always has `stopped_at`, so its text already said "This link was reset on <day>". |
| src/band-page.tsx:72-81, 553-594 | Reset link now sets `confirming = "reset-link"`. In its place come the ask "Reset the link? The old link and QR stop working." (`account-note friends-notice`), then **Yes, reset** (`account-secondary`, does the old reset through `run`) and **Cancel** (`account-link`). Focus moves to Cancel when the ask opens and back to Reset link after Cancel. `go()` and `run()` already clear `confirming`. |
| scripts/check-removed-member-code.ts, package.json (one line) | The new check (below). |

## The new check: check:removed-member-code

A real Worker (Miniflare) plus headless Edge with CDP touch. Sam is signed in on the page; Mike, Lee, Ann, Dana and Terry are password players on their own phones.

- **removed old link**: Mike removes Lee and Sam. Lee's pre-removal invite gets `[410, "code-removed"]` twice, and the reply names no person or band. The `/c/` link of that live code still answers 302 to `?open=bands&code=` (codes.ts redirect unchanged). The same link still joins Ann, who was never removed. Sam opens the link in the app, and the Bands sheet alert reads exactly "You were removed from this band. Ask an admin for a new link." with no name in it.
- **new link rejoins**: Lee's old link still says code-removed until Mike resets. Then the link made after the removal lets Lee back in as a member. Sam opens that new link in the app, lands on Mike's Band with "You joined Mike's Band.", and is a member again. The rejoin rule itself is unchanged; this case goes red on the old code at its first step, where the old link must say "removed".
- **reset headline**: Terry resets his band link. The `/c/` page answers 410 with `<h1>This link was reset</h1>` and the text "This link was reset on <Month D, YYYY>. Ask for a fresh one." It names no person or band. A band invite stopped one at a time (Stop this code) says reset too. A stopped friend link keeps "This code was stopped".
- **reset asks**: on Show as QR, Reset link shows the ask with Yes, reset and Cancel, and Reset link itself is gone. Asking sends 0 reset-link requests. Cancel takes the ask away, sends 0 requests, puts focus back on Reset link, and the old link still joins Ann. Reset link, then Yes, reset gives the notice "Link reset.", exactly 1 request, the old link now `[410, "code-stopped"]`, and a new link that joins Dana.
- **reset ask screens 360-1280 px, day and stage**: 360, 390, 768, 1024 and 1280 px, each in day and stage (`data-theme`). Reset link, Yes, reset and Cancel are each one line, at least 44x44 px, on screen and not covered. The ask is on screen, with no sideways scroll. The ask's colour differs between day and stage (theme tokens). Looking at it everywhere sends no reset.
- **reset asks: Yes with no signal** (fix pass 2): with the phone offline, Yes shows the connection error and no notice. The ask closes, Reset link comes back enabled and focused, and exactly 1 request is tried, with none resent on reconnect. The old link still joins.
- **reset asks: Yes after Sam stops being an admin** (fix pass 2): another admin demotes Sam while the ask is open. Yes gets the server's refusal, and the ask and Reset link go away with no notice. The other admin's link still joins.
- **no page errors**.

prefers-reduced-motion: the ask adds no motion (no transition or animation), so nothing to test there.

Screenshots (10: five widths, day and stage) are in `C:\Users\order\cooks\reports\removed-member-message\shots\reset-ask-<width>-<day|stage>.png`, outside the repo to keep the diff small. At 360 px the ask fits one line, and Yes, reset and Cancel are full-width 44 px controls in both themes (I looked at 360 day and 360 stage).

## Bite proof (red on the old code, by name), then green 3 runs

Red: the check alone at `cf18263` (old code), exit=1, all five feature cases FAIL by name. Log `C:/Users/order/cooks/runs/My-Lead-Sheet_removed-member-message_20261214-192918/tool-logs/20261214-193345-479087-red-old.log`:
```
FAIL removed old link: Lee's pre-removal invite says he was removed ({"error":"code-stopped"})
FAIL new link rejoins: before a new link, Lee's old one says he was removed
FAIL reset headline: the headline says reset (... <h1>This code was stopped</h1><p>This link was reset on December 15, 2026. ...
FAIL reset asks: timed out waiting for the Reset the link? ask at ...
FAIL reset ask screens 360-1280 px, day and stage: timed out waiting for the ask at 360 px day at ...
ok   no page errors
check:removed-member-code: 5 failed
```
Green, 3 runs at `a0254c9`, each `exit=0`, 6 `ok` lines, "check:removed-member-code: all passed":
`...tool-logs/20261214-193526-479159-green1.log`, `...-194715-479656-green2.log`, `...-194744-479696-green3.log`.

Per-piece mutation (`reports/removed-member-message/mutate.mjs`; results in `mutate-results.txt`). Each mutant edits one source line, runs the whole check, and restores the file from memory (`git status` was clean afterwards). 7 of 7 KILLED:

| Mutant | Source change | Cases that went red |
|---|---|---|
| M1 | room-members.ts join throws code-stopped again | removed old link, new link rejoins |
| M2 | refused.ts code-removed 403 | removed old link |
| M3 | code-link.ts code-removed words back to the stopped words | removed old link (the app's words) |
| M4 | codes.ts band headline keyed to kind gig | reset headline |
| M5 | Reset link resets on tap (no ask) | reset asks, reset ask screens |
| M6 | Cancel does not put focus back | reset asks |
| M7 | Cancel also sends reset-link | reset asks, reset ask screens |

## Rule flips (MAY-RE-PIN only, only the asserts the change forces)

Before the re-pins, on the fixed code (logs `...-193605-479192-pre-repin-bands.log`, `...-193621-479225-pre-repin-member-confirms.log`, `...-193741-479258-pre-repin-join-links.log`), each check failed only at the briefed site:
- `check:bands:142`: `"code-stopped"` became `"code-removed"` (Dana's pre-removal code). The run had aborted at :142, so :264 was not reached.
- `check:bands:265`: added `await app.click("Yes, reset");` after `app.click("Reset link")`, the confirm Yes the ask now needs.
- `check:member-confirms:308`: `[410, "code-stopped"]` became `[410, "code-removed"]` (Lee's pre-removal link).
- `check:member-confirms:318-322`: after the existing "Sam taps Reset link" step, the same find-enabled-and-click step for "Yes, reset".
- `check:join-links:138`: band invite headline `/This code was stopped/` became `/This link was reset/`. Its text pin `resetWords` was already "This link was reset on ..." and is unchanged.

No other check went red, so there is no REPIN-NEEDED.

## Checks run (all through `q`, Edge on Windows)

| Command | Exit | Log |
|---|---|---|
| npm run build | 0 | tool-logs/20261214-193515-479130-build.log |
| npm run check:removed-member-code (3 green runs) | 0, 0, 0 | green1/green2/green3 logs above |
| npm run check:bands | 0 | tool-logs/20261214-193902-479292-after-bands.log |
| npm run check:member-confirms | 0 | tool-logs/20261214-194008-479342-after-member-confirms.log |
| npm run check:join-links | 0 | tool-logs/20261214-194132-479384-after-join-links.log |
| npm run check:codes | 0 | tool-logs/20261214-194238-479437-after-codes.log |
| npm run check:hold-members | 0 | tool-logs/20261214-194254-479472-after-hold-members.log |
| npm run check:ux-invite-links | 0 | tool-logs/20261214-194501-479545-after-ux-invite-links.log |
| npm run check:ux-band-page | 0 | tool-logs/20261214-194615-479600-after-ux-band-page.log |
| npm run lint | n/a | package.json has no `lint` script (only `lint:report`) |

All tool-logs paths are under `C:/Users/order/cooks/runs/My-Lead-Sheet_removed-member-message_20261214-192918/`. The box verify uses Chrome on Linux; this laptop ran Edge. None of these checks needed the Windows path shim.

## Notes and questions

- `/pstack:poteto-mode`: the Skill tool refused it ("disable-model-invocation"; user-invoke only). I worked the brief without it.
- worker/codes.ts scope: the brief owns "HEADLINE, whyLine". The kind-specific headline is picked in `codeLanding`, which already chose `GUEST_HEADLINE` by kind. I added the parallel `BAND_HEADLINE` there (three lines). `whyLine` needed no change.
- The Yes label is "Yes, reset", following the existing "Yes, remove" and "Yes, leave <band>". The brief says "Yes/Cancel"; the re-pinned checks tap "Yes, reset".
- Unchanged on purpose: GUEST_HEADLINE and guest words; `preview`'s code-stopped for an inviter who is no longer an admin (check:hold-members :286/:288 still pass); who may rejoin.
- The member Remove ask (MEMBER_MENU.removeAsk) already tells the admin to reset the link to bring a player back. It is still true and untouched.
- CLAUDE.md vs the Nov 13 plan: no disagreement met for this change.
- EDGE-CASES row: `reports/removed-member-message/EDGE-CASES-row.md` claims EC-231 (EC-230 was the highest claimed at 19:40 ET). Grep before pasting.

## Fix pass 1 (self-verify VERDICT FAIL, one P2 and five P3 nits)

Log folder for this pass: `C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-removed-member-message-self-fix1_20261214-201212/tool-logs/`. Commits: `e1cc18a` (check cases only, red on the old product), then the fix and this paperwork, then a results commit.

| Finding | What I did | Proof |
|---|---|---|
| P2 band-page.tsx:78: opening the ask moves focus to Cancel, but no case asserts it | "reset asks" asserts `document.activeElement` is Cancel right after the ask opens (check :233). The product was already right, so the fail-before is the judge's own mutant, added as M8 to `mutate.mjs`. | M8 KILLED (below) |
| P3 band-page.tsx:573: after Yes, reset focus drops to body | Fixed. Yes sets `backToReset.current = true` before `run`, the same as Cancel, so the effect puts focus on Reset link when `run` clears `confirming`. `run` clears `busy` in the same render, so Reset link is enabled by then and can take focus. "reset asks" waits for focus on Reset link after Yes. | red at `e1cc18a` (old product + new check), green after; M9 KILLED |
| P3 scripts check :296: the no-page-errors filter drops any line matching /stopped/i | Dropped `stopped` from the filter. No step in this check produces a page error with that word. | green run, "ok no page errors" |
| P3 band-page.tsx:554: Escape leaves the ask open | Not changed. The Leave and Remove asks on this page also ignore Escape. The fix belongs to all of them, not just Reset. | n/a |
| P3 code-link.ts:28: "Ask an admin for a new link" vs Invite re-sharing the same code | Not changed. The words were decided by the owner, and per-person re-invite was REJECTED (F14). | n/a |
| P3 bands-sheet.tsx:252: scanned-code Join path not driven | Not changed. Both paths read the same `MESSAGES` (spreads `CODE_REFUSED`), and M3 proves the words through the tapped path. | n/a |

Mutants M6 (Cancel focus), M8 and M9 were run against the fixed tree. M6's pattern now includes the line after it, because `backToReset.current = true;` appears twice.

Fix-pass results (filled in after the runs):

| Run | Exit | Log |
|---|---|---|
| check:removed-member-code at `e1cc18a` (new check, old product) | 1, only "reset asks" FAIL: "timed out waiting for focus back on Reset link after Yes" | tool-logs/20261214-201327-481702-red-on-head.log |
| check:removed-member-code at `a4581ba` (fixed) | 0, 6 ok, "all passed" | tool-logs/20261214-201508-481753-green-fix1.log |
| mutate.mjs M6, M8, M9 at `a4581ba` | 0; M6 KILLED ("focus is back on Reset link"), M8 KILLED ("focus moves to Cancel when the ask opens"), M9 KILLED ("timed out waiting for focus back on Reset link after Yes"); `git status` clean afterwards | tool-logs/20261214-201541-481783-mutate-m6-m8-m9.log |
| check:removed-member-code at `8453f86` (same command and label as the red run, rerun for the Stop hook) | 0, 6 ok, "all passed" | tool-logs/20261214-202008-481879-red-on-head.log |
| check:bands (taps Yes, reset) | 0, 12 ok | tool-logs/20261214-201715-481808-fix1-bands.log |
| check:member-confirms (taps Yes, reset) | 0, 6 ok | tool-logs/20261214-201816-481837-fix1-member-confirms.log |

Not run, per the runner rule: the full `npm run verify`.

## Fix pass 2 (laptop verify of PR #256 at 4678151: VERDICT FAIL, two P2s)

Log folder for this pass: `C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-removed-member-message-fix_20261214-205847/tool-logs/`. One commit. No product code changed: head's product already behaves correctly on a failed Yes. What it lacked was a check, plus one malformed table row.

| Finding | What I did | Proof |
|---|---|---|
| P2 state-machine band-page.tsx:564-572: no check drives a **Yes, reset** that fails | Two new cases in check:removed-member-code. **reset asks: Yes with no signal** opens the ask, goes offline (CDP `Network.emulateNetworkConditions`) and taps Yes. Then it asserts: the connection error shows, no "Link reset." appears, the ask closes, Reset link is back enabled and focused, and exactly 1 request is sent. Back online, nothing is resent after 1.5 s, the old link still joins Lee, and the ask opens and cancels again. **reset asks: Yes after Sam stops being an admin**: Sam makes Ann an admin, opens the ask, and Ann demotes Sam on her own phone. Sam taps Yes. Then it asserts: the server's "Only a band admin can do that." shows, the ask and Reset link go away, there is no false notice, exactly 1 request is sent, and Ann's link still joins Terry. Ann then makes Sam an admin again. Both run after the screen sweep, so a red one cannot leave Sam demoted for it. | Head's product is correct, so the new cases are green on it (`head-new-cases` exit 0). They go red on the mutants the verify described, added to `mutate.mjs`: M10 ask stays open after an error, M11 busy left set after an error, M12 focus not returned after an error, M13 notice set before the answer, M14 no reread after a refusal. All 5 were KILLED (`mutants-m10-m14` exit 0), and every one of them passes every committed check at 4678151. |
| P2 paperwork REPORT.md:144-145: "reset confirm" row has an empty Log path cell, and its path is a stray fifth cell on the next row | Moved the path back into row 144. Added `evidence-cells.awk`, which fails when any EVIDENCE row does not have exactly 4 cells. | At 4678151: `git show HEAD:…/REPORT.md \| awk -f evidence-cells.awk` gives "row 144: 3 cells, row 145: 5 cells, EVIDENCE FAIL 2 malformed rows", exit 1. Now: "EVIDENCE ok every row has 4 cells", exit 0. |
| P3 stale-ui band-page.tsx:290: `asAdmin`'s demoted path leaves `confirming` | Not changed. The stale ask cannot be seen. The only way back to the invite view is Show as QR, which calls `go()`, and `go()` clears `confirming` first. The band view renders nothing for `"reset-link"`. I wrote a case for the verify's repro (ask open, demoted, Copy link, promoted again, Show as QR). It could only pass at head, so I dropped it rather than commit a test that never bites. | reasoning, band-page.tsx:94-99 and :650 |
| P3 layout-width check :264: no 1440 px | Not changed. Adding it means renaming the case "360-1280 px", and a renamed case trips the weakened-check scan. The brief asked for 360-1280. | n/a |
| P3 code-link.ts:27/:28 (in-app words for a reset invite; an old bundle meeting `code-removed`), P3 band-page.tsx:554 Escape, P3 PRE-EXISTING band-page.tsx:142 double admin note | Not changed. These are outside the brief's scope (landing page only, words decided by the owner), the Escape fix belongs to all three asks on the page, and the double note is pre-existing. | n/a |

Fix-pass 2 results:

| Run | Exit | Log |
|---|---|---|
| check:removed-member-code, `RMC_ONLY='^reset asks'`, new cases on the head product | 0, 3 ok | tool-logs/20261214-210144-800-head-new-cases.log |
| mutate.mjs M10-M14, `RMC_ONLY='^reset asks'` | 0; all 5 KILLED; `git status` shows no src/ change afterwards | tool-logs/20261214-210255-254-mutants-m10-m14.log |
| npm run build | 0 | tool-logs/20261214-210647-1754-build.log |
| check:removed-member-code (full) | 0, 8 ok, "all passed" | tool-logs/20261214-210714-1783-green-full.log |
| check:removed-member-code (full, second run) | 0, 8 ok, "all passed" | tool-logs/20261214-210804-303-green-full-2.log |

Not run, per the brief: the full suite, `npm run verify`, and checks the findings do not name. check:bands and check:member-confirms test files this pass did not touch.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| true removed message | check:removed-member-code "removed old link" (red on old code; green 3 runs; M1/M2/M3 killed) | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_removed-member-message_20261214-192918/tool-logs/20261214-194744-479696-green3.log |
| rejoin unchanged | check:removed-member-code "new link rejoins" (red on old code at its code-removed step; green 3 runs; M1 killed) | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_removed-member-message_20261214-192918/tool-logs/20261214-194744-479696-green3.log |
| reset wording | check:removed-member-code "reset headline" (red on old code; green 3 runs; M4 killed) | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_removed-member-message_20261214-192918/tool-logs/20261214-194744-479696-green3.log |
| reset confirm | check:removed-member-code "reset asks" (red on old code; green 3 runs; M5/M6/M7 killed) | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_removed-member-message_20261214-192918/tool-logs/20261214-194744-479696-green3.log |
| reset ask focus (fix pass 1) | check:removed-member-code "reset asks": focus on Cancel when the ask opens (M8 killed), back on Reset link after Yes (red at e1cc18a, M9 killed) | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-removed-member-message-self-fix1_20261214-201212/tool-logs/20261214-201541-481783-mutate-m6-m8-m9.log |
| failed Yes, reset (fix pass 2) | check:removed-member-code "reset asks: Yes with no signal" and "reset asks: Yes after Sam stops being an admin" (green on head product; M10-M14 killed) | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-removed-member-message-fix_20261214-205847/tool-logs/20261214-210255-254-mutants-m10-m14.log |
