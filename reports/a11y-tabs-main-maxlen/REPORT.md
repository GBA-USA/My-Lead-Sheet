## HANDOFF
GOAL: Screen readers get proper band tabs and a main landmark, and song fields can't take unbounded text.
DECIDED: Opus high, after delete-tap-through, backup-flush-on-hide and display-name-clean (shared files). src/band-page.tsx:508-512: the tablist holds the buttons directly (role=tab and aria-selected on the button, no wrapping span). src/App.tsx: the root <div className={onStage ? "app gig-stage" : "app"}> (:265) gains role="main" on the same line (keep the div: check-theme-river.ts:379 keys on "div.app"); #sheet-scroll keeps role=tabpanel (check-screens.ts:84); the Chat badge moves inside the Chat button after its label (check-ux-band-page.ts:329). src/band-library.css: the .band-tabs [role="tab"] rules (:117-143, :411-425) re-target to the button, same values, no visual change. src/song-editor.tsx: title and artist maxLength 200, chart text maxLength 12000, and every paste keeps at most 12000 chart characters: one clamp in shown() (song-editor.tsx:106: .slice(0, 12000) on its result), which every paste path goes through: box onPaste :688-697 and Paste a sheet :498-505 via takePaste/show, the view switch :486 (buttons :556/:561), and initialEditor :276/:282 via formWithPaste; keeps :374's fresh test true (worker/room-library.ts:549,660 limits).
REJECTED: re-enabling zoom (Terry D23: keep blocked); restyling the tabs (selectors move, values stay).
Ruled out: focus trap (cook song-editor-focus-trap); tap sizes (F13, held).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET3 V3-21 (board P2f) band-page tabs; V3-22 (lane 1 N16) no <main>; V3-23 (lane 1 N19) no maxLength (/workspace/groovist-qa-2026-12-14/VET3.md), re-read at your start head.
NEEDS TERRY: none. Terry go Dec 14 2026 6:32 AM ET (pt1867u, "fix the twelve that you verified").
Changes: band tabs: span role=tab wrappers removed (buttons keep their text); one main landmark (role=main on the app root).

# a11y-tabs-main-maxlen: report (PR #260)

Written in fix round 3 (Dec 15 2026, laptop, Edge), after the laptop verify failed 8dde348. The cook's first pass and fix rounds 1 and 2 left no REPORT.md. This report covers all four commits of the work and this round. Logs from the cook's own runs are not on this laptop. Where a row cites them, it says so. The red-on-old and green proofs below come from the verifier's runs (`runs\My-Lead-Sheet_mlsb-ux-a11y-tabs-main-maxlen-verify_20261215-081208\tool-logs`, "verify logs" below) and from this round's runs (`runs\My-Lead-Sheet_mlsb-ux-a11y-tabs-main-maxlen-fix_20261215-082431\tool-logs`, "fix logs" below).

## What changed (whole PR)

- `src/band-page.tsx`: each band tab is the `<button role="tab" aria-selected>` the tablist holds directly. The Chat unread `.chat-badge` sits inside the Chat button, after its label.
- `src/App.tsx`: `role="main"` on the app root `div.app`, on the same line. Line count is unchanged (459 at base and head).
- `src/song-editor.tsx`: Title and Artist `maxLength={200}`, chart `maxLength={12000}`, and `shown()` slices its result at 12000, so every paste path ends at most 12000.
- `src/band-library.css`: the tab rules re-target the button (`.band-page .band-tabs [role="tab"]`, which outranks High contrast's box on every button). In High contrast the tab keeps the theme's 2 px box on all four sides, and the selected tab's 3 px marker is a shadow outside it (fix 1, fix 2). In this round, with an unread badge the tab lays out as a grid, so the label keeps the old inner button's room and the badge sits flush right (fix 3, below).
- `scripts/check-a11y-basics.ts`: new check, 9 cases (below).
- Re-pins: `check-ux-band-page.ts:105` (MAY-RE-PIN), plus `check-ux-collapse-everywhere.ts:227` and `check-ux-layout-fix.ts:226` (not on the list; see Rule flips and REPIN-NEEDED).

## Fix round 3 (this round): verify findings on 8dde348

### Finding 2 (P2 layout-width): Chat unread badge moved

Cause. The old wrapper span was the flex row. Its inner button took `flex: 1`, so the badge sat at the wrapper's right edge. Once the button became the tab, the label and badge were one centred group (phones) or one left-packed group (768 px and up). So the badge ended up beside the label.

Case first. "band tabs DOM (unread badge)" now asserts the badge's place at 360, 768 and 1280 px:
- the badge ends flush at the tab's right edge (within 0.5 px),
- on phones the label is centred in the room left of the badge (the old inner button's content box), and from 768 px it starts 15 px into the tab (3 px marker plus 12 px padding),
- on phones every tab keeps one width.
These are box relations taken from the CSS, so they hold for any font. They pin no pixel height or width.

Red on 8dde348 (fix logs `20261215-082810-264-a11y-badge-head.log`, exit 1):
`360 px: the badge ends 9.19 px short of the tab's right edge`, `360 px: the label is 4.59 px off the centre of the room left of the badge`, `768 px: the badge ends 144.36 px short ...`, `1280 px: the badge ends 144.36 px short ...`.

Fix. In `src/band-library.css`, only under `.band-tabs [role="tab"]` selectors:
- `.band-page .band-tabs [role="tab"]:has(> .chat-badge)` uses `display: grid; grid-template-columns: minmax(0, 1fr) auto`. Column 1 is the old inner button's content box, so the label sits where it did.
- `.band-tabs [role="tab"] > .chat-badge` uses `position: relative; left: 4px` (12 px from 768 px), which moves the badge into the tab's right padding, flush right. The old badge sat outside the inner button's padding.
- A first try that dropped the tab's right padding made the content-box Chat tab 4 px narrower on phones. The new widths assert caught it (fix logs `20261215-083005-619-a11y-badge-fix1-widths.log`: `360 px: the tabs differ in width ([80,76,80,80])`).

Green (fix logs `20261215-083058-930-a11y-badge-fix2.log`, exit 0). Compared with the verifier's base 5f581a0 run on this laptop (`%TEMP%\pr260\rects-base.json`, `shots-base`), the `360-badge` and `1280-badge` boxes for all four tabs (tab, label, badge) are equal. `tabs-360-badge.png` and `tabs-1280-badge.png` are byte-identical to base (measured, `cmp`).

Still different (inferred from the CSS, not measured): in High contrast with an unread badge, the theme's 2 px box now goes round the badge too, because the badge is inside the one button. The old box went round the label only. The badge ends at the box's inner edge. This follows from the brief's decision to move the badge inside the button.

### Finding 1 (P0 other): re-pins outside MAY-RE-PIN

Both checks post 24 unread band messages before they tap Chat (`check-ux-collapse-everywhere.ts:192`, `check-ux-layout-fix.ts:202`). With the badge inside the button (brief DECIDED), the Chat tab's text is "Chat24", so `app.click("Chat", ".band-tabs")` finds no button. The re-pin is forced by the decided change, so it is not optional. It is still outside the pin list, so it needs the CoS. See REPIN-NEEDED.

What this round did:
- It put back what the re-pin had dropped compared with `app.click` (`app-page.ts:30-35`): the `a <name> button to tap` assert, the `!disabled` filter and the `settle()`. Now only the match rule differs (first text node, not whole text), which is the form checks.md prescribes for `check-ux-band-page.ts:105`.
- Proof the old line is red at this head: with the original `app.click(name, ...)` line put back (the file then matched base 5f581a0 exactly), check:ux-collapse-everywhere exit 1, `FAIL every other route ... folds ...: a Chat button to tap`, other 5 cases ok (fix logs `20261215-083218-198-collapse-baseline-tap.log`). The file was restored after the run.
- Both re-pinned checks green after the change: check:ux-collapse-everywhere exit 0, 6 ok (fix logs `20261215-083730-939-collapse-final.log`), check:ux-layout-fix exit 0, 11 ok (fix logs `20261215-084021-1108-layout-fix-final.log`).

This round cannot clear the finding. Only the CoS can add these sites to MAY-RE-PIN in `briefs\a11y-tabs-main-maxlen.checks.md`, which is outside this cook's write jail. The 8dde348 message says "CoS-approved". The verifier found no record of that approval, and I found none either. I log both sites below rather than repeat that claim.

### Findings 3 and 4 (P2 paperwork)

- This REPORT.md, committed at `reports/a11y-tabs-main-maxlen/REPORT.md`.
- `reports/a11y-tabs-main-maxlen/EDGE-CASES-row.md`: EC-236 (fix 1), EC-237 (fix 2), EC-238 (this round), ready for the CoS to paste into `cooks\EDGE-CASES.md`, which is outside the jail.
- `reports/a11y-tabs-main-maxlen/FIX-PROOF.txt` (untracked on this branch, so left uncommitted as briefed).

## Rule flips

| Check:line | Before | After | Why forced | On MAY-RE-PIN | Commit |
|---|---|---|---|---|---|
| check-ux-band-page.ts:105 | `app.click(name, page .band-tabs)` | tap the `[role=tab]` whose first text node is the name; :108 `until` unchanged | the Chat button holds its unread badge (:329-331 badge case) | yes | fb39cce |
| check-ux-collapse-everywhere.ts:227 | `app.click(name, page .band-tabs)` | same match rule, with the `a <name> button to tap` assert, `!disabled` and `settle()` kept; next-line `until` unchanged | 24 unread band messages before the Chat tap (:192) | **no**: REPIN-NEEDED | 8dde348, assert restored in fix 3 |
| check-ux-layout-fix.ts:226 | `app.click(name, page .band-tabs)` | same as above | 24 unread band messages before the Chat tap (:202) | **no**: REPIN-NEEDED | 8dde348, assert restored in fix 3 |
| check-a11y-basics.ts (own new check) | fix 1 asserted a box of 0 px top and right in High contrast | asserts the `--control-border` box on all four sides | CI check:ux-theme-sweep requires that box on every High contrast button | own check, not merged | 8dde348 |
| check-a11y-basics.ts (own new check) | badge case asserted DOM order only | also asserts the badge's place and equal phone widths | verify finding 2 | own check, stronger | fix 3 |

`check-setlist-code.ts:149` was not touched (its :300 run has no unread badge on the tap).

## REPIN-NEEDED

- `REPIN-NEEDED check:ux-collapse-everywhere:227 the brief-decided Chat badge inside the tab button makes the Chat tab's text "Chat24" after the check's 24 unread messages (:192), so app.click("Chat") finds no button; re-pinned to the MAY-RE-PIN :105 form with app.click's assert, !disabled and settle kept. CoS: add to MAY-RE-PIN or reject.`
- `REPIN-NEEDED check:ux-layout-fix:226 same cause (24 unread at :202), same form. CoS: add to MAY-RE-PIN or reject.`

## The check: scripts/check-a11y-basics.ts, bite proof per case

Real headless Chrome or Edge (`CHROME`) against the built app and a local Worker. "Red on old" is the head check run on base 5f581a0 by the verifier (verify logs `20261215-081736-1016-a11y-basics-base.log`, exit 1, 9 FAIL by name).

| Case | Red on old (base 5f581a0) | Other bite |
|---|---|---|
| band tabs DOM | FAIL "the tablist holds the tab buttons directly" (base log :1) | none needed |
| tab styles | FAIL (base log :27) | brief mutant, `border: 0` after `border-bottom`: FAIL at 360/390 light and dark (verify logs `20261215-082105-499-a11y-tabstyles-mutant2.log`) |
| tab styles (high contrast) | FAIL (base log :44) | red on 94947c1 at 5 of 5 widths (fix 1 commit message; cook's log not on this laptop) and on 121aca0 with no top box (fix 2 commit message) |
| band tabs DOM (unread badge) | FAIL (base log :56) | badge-place assert red on 8dde348 and width assert red on the padding-0 try (fix 3, above) |
| one main | FAIL "every route has one main landmark (14 routes ...)" (base log :82) | none needed |
| maxLength: Title/Artist/Chart attributes | FAIL (base log :145) | none needed |
| maxLength: box paste 13000 | FAIL (base log :157) | none needed |
| maxLength: Paste a sheet 13000 | FAIL (base log :158) | none needed |
| maxLength: song page paste 13000 | FAIL (base log :159) | none needed |

## Checks run this round (laptop, Edge, one at a time)

| Command | Result | Fix log |
|---|---|---|
| npm run build | exit 0 | 20261215-083522-625-build-final.log |
| npm run check:a11y-basics | exit 0, 9 ok, twice | 20261215-083548-726-a11y-basics-final.log, 20261215-084219-3-a11y-basics-final2.log |
| npm run check:ux-band-page | exit 0, 21 ok | 20261215-083627-836-ux-band-page-final.log |
| npm run check:ux-collapse-everywhere | exit 0, 6 ok | 20261215-083730-939-collapse-final.log |
| npm run check:ux-layout-fix | exit 0, 11 ok | 20261215-084021-1108-layout-fix-final.log |
| prettier on the 4 changed files | no added drift (my lines 0; the two re-pinned check files carry 349 and 381 lines of drift at head too) | measured in-session |
| eslint on the 3 changed checks | no added errors (the same 4 errors at head, lines 33-35 and 127-130, none in the edited lines) | 20261215-083545-697-eslint-changed.log |

Not run here, as briefed: the full suite and `npm run verify` (the merge gate runs them). `check:ux-theme-sweep` is known flaky and not named by the findings. CI Deep verify passed all 176 checks on 8dde348 (verify report).

## Nits from the verify, left as they are

- P3 `src/song-editor.tsx:107`: the 12000 clamp cuts a long paste with no notice, and `.slice` can split a surrogate pair at the cut. The brief decided the clamp and asked for no notice.
- P3 pre-existing `src/song-editor.tsx:120`, `src/song-paste.ts:209,386`: a pasted `{title:}` or `Title:` line longer than 200 fills Title from code, so `maxLength` does not cap it. A band share is then refused `bad-request` (`worker/room-library.ts:660`). Outside this brief's owned lines.
- P3 `src/band-page.tsx:518`: no arrow-key roving focus and no `aria-controls` (APG tabs pattern). Not asked by the brief.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| no nested tabs | check:a11y-basics "band tabs DOM" | PASS | fix logs 20261215-084219-3-a11y-basics-final2.log |
| tabs look unchanged | check:a11y-basics "tab styles", "tab styles (high contrast)" | PASS | fix logs 20261215-084219-3-a11y-basics-final2.log |
| unread badge keeps its place (fix 3) | check:a11y-basics "band tabs DOM (unread badge)", plus boxes and PNGs equal to base at 360 and 1280 | PASS | fix logs 20261215-084219-3-a11y-basics-final2.log; fix logs 20261215-083058-930-a11y-badge-fix2.log |
| main landmark | check:a11y-basics "one main" | PASS | fix logs 20261215-084219-3-a11y-basics-final2.log |
| field limits | check:a11y-basics "maxLength" (4 cases) | PASS | fix logs 20261215-084219-3-a11y-basics-final2.log |
| App.tsx net-zero | check:metronome-start (not re-run this round: App.tsx untouched since 5f581a0 line count, 459 lines, longest 368, verify report) | PASS (verify) | verify report, App.tsx row |
| re-pinned band-tab taps still open each section | check:ux-band-page, check:ux-collapse-everywhere, check:ux-layout-fix | PASS | fix logs 20261215-083627-836-ux-band-page-final.log, 20261215-083730-939-collapse-final.log, 20261215-084021-1108-layout-fix-final.log |
| re-pins on the MAY-RE-PIN list | checks.md lists :105 and :149 only | UNPROVEN (needs CoS: REPIN-NEEDED x2) | briefs\a11y-tabs-main-maxlen.checks.md |
