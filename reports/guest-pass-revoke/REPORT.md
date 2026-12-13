## HANDOFF
GOAL: After an admin revokes a guest pass its QR and link go away, Revoke asks first, and the pass end time shows its date.
DECIDED: Neon writer (agy gemini-4-neon-high; Terry t1734u, Dec 13 2:03 AM ET). The Opus judge reviews; Opus takes over after 2 Neon failures. This cook runs in the agy sandbox: no Bash outside it, npm run only, no network tools. Add only new checks; never edit an existing check (if one goes red, write REPIN-NEEDED <check>:<line> <reason> in REPORT.md and stop). UI only: no Worker change.
REJECTED: Worker or pass-rule changes; the date picker question (Claude saw none; real-phone retest, not this cook).
Ruled out: Make admin confirm (cook member-confirms); D41 (cook gig-end-first-open owns gig-view.tsx).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
STATUS (self-check fix pass 1, Opus, Dec 13 2026): DONE. All 3 evidence rows PASS at 5ed0626 (product tree identical to 4069765 and 13a6e1b outside scripts/check-guest-pass-revoke.ts). Each case has a bite-proof mutation with its log. Product code unchanged this pass. Runs used Edge on Windows (the box verify uses Chrome on Linux); no full verify, per the runner rule.
EDGE-CASES: pending row EC-163 in reports/guest-pass-revoke/EDGE-CASES-row.md (cooks/EDGE-CASES.md is outside the write jail).

## What changed
The Neon writer's two commits (3b91b83 tests first, 13a6e1b code) are unchanged. They touch only the owned files: `src/guest-pass.tsx`, the new `scripts/check-guest-pass-revoke.ts` and one `package.json` line.

- `src/guest-pass.tsx`: `endLine` adds `month: "short", day: "numeric"`, so the line reads like "Ends Sun, Dec 20, 7:00 PM". Revoke opens "Revoke this pass?" with Yes, revoke and Cancel, and sends nothing until Yes. On success the made-pass QR and link panel closes when it shows the revoked pass, and the row reads "Ended by the band". On failure the pass stays live, its QR stays up, the offline line shows and Revoke comes back.
- Fix pass 1 adds one assert to the check's width and theme sweep: every listed button (Yes, revoke and Cancel) is at least 44 px tall at each of 360, 390, 768, 1024 and 1280 px, day and stage.

No Worker, storage or SQL change. No existing check edited.

## Fix pass 1
| Finding | What was done | Fail before | Pass after |
|---|---|---|---|
| P2 paperwork, REPORT.md missing | This folder: REPORT.md, FIX-PROOF.txt, EDGE-CASES-row.md, mutate.sh and proof/paperwork.mjs | paperwork.mjs on the 13a6e1b tree: 25 FAIL, exit 1, `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113450-303580-paperwork-base-13a6e1b.log` | `node reports/guest-pass-revoke/proof/paperwork.mjs .` on the fix head, log named in FIX-PROOF.txt |
| P3 sweep skips 44 px | New assert in the sweep, `scripts/check-guest-pass-revoke.ts:337` | M6 below | M6 exit 1 and three head greens, see Fix pass 1 proof |
| P3 failed revoke closes the ask | No change. It is the intended behaviour, and the check pins it (`scripts/check-guest-pass-revoke.ts:506`) | n/a | n/a |

## Fix pass 1 proof
All runs go through `q`. Logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs`.

| Run | Tree | Result | Log |
|---|---|---|---|
| paperwork.mjs, before | 13a6e1b (scratch worktree) | exit 1, 25 FAIL | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113450-303580-paperwork-base-13a6e1b.log` |
| check:guest-pass-revoke, head 1/3 | 4069765 (scratch worktree, `mutate.sh head`) | exit 0, 7 ok | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113601-303637-head-4069765.log` |
| check:guest-pass-revoke, head 2/3 | 5ed0626 worktree | exit 0, 7 ok | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-114148-304215-head-5ed0626-run2.log` |
| check:guest-pass-revoke, head 3/3 | 5ed0626 worktree | exit 0, 7 ok | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-114201-304245-head-5ed0626-run3.log` |

`git diff --stat 4069765 5ed0626 -- . ':!reports'` is empty, so the three head runs cover one product and check tree.

The 44 px assert took three tries to bite, and that is a finding. The ask buttons get their height from three overlapping rules: `.band-page button` sets 48 px (`src/band-library.css:27`), `.gig-ask .account-primary` sets 64 px (`src/gig-live.css:215`), and `.account-link` sets 44 px (`src/account.css:100`). The `.friends-actions` flex row stretches Cancel to Yes, revoke's height, so the `.account-link` rule the nit names never decides Cancel's height here (inferred from the CSS; M6a staying green fits it). M6a (that rule alone) and M6b (both class names stripped) survived. A probe measured both buttons at 48 px under M6b (`C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-114029-304104-probe-m6-heights.log`). Only M6, which removes all three layers, turns the case red. Any single CSS slip keeps 44 px, so the case guards the combined regression.

## Bite proof
Each mutation runs in its own scratch worktree under %TEMP% (`bash reports/guest-pass-revoke/mutate.sh <id>`), and the tree is removed afterwards. M1 to M5 and M6a ran on 4069765, M6b on fd04bb3 and M6 on 5ed0626, all the same product tree. "Red" names the FAIL lines from the log.

| # | Mutation | Must turn red | Exit | Log |
|---|---|---|---|---|
| M1 | `endLine` drops `month: "short", day: "numeric", ` | "end line date" pure, "end line date" in app (also "qr closes", whose panel end line needs the date) | exit 1 | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113621-303702-mutate-M1.log` |
| M2 | revoke drops the `setView(... ? "list" : current)` line | "qr closes" (timed out waiting for QR and link to go), revoking a different pass | exit 1 | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113635-303753-mutate-M2.log` |
| M3 | revoke closes the panel always: `setView("list")` | revoking a different pass (QR panel for the live pass must stay) | exit 1 | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113710-303804-mutate-M3.log` |
| M4 | Revoke button calls `revoke(pass.passId)` with no ask | "cancel keeps", "qr closes", revoking a different pass, offline revoke failure (all wait for "Revoke this pass?") | exit 1 | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113729-303855-mutate-M4.log` |
| M5 | revoke error handler becomes `() => {}` | offline revoke failure (timed out waiting for the offline line) | exit 1 | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113816-303906-mutate-M5.log` |
| M6 | `src/band-library.css` drops `.band-page button,` and `src/guest-pass.tsx` strips `account-primary` and `account-link` from Yes, revoke and Cancel | "qr closes" sweep, 44 px tap target ("Yes, revoke" at 360px day: height 26) | exit 1 | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-114121-304177-mutate-M6.log` |
| M6a | `src/account.css` `.account-link` min-height 44px -> 24px | none expected after the probe: survived, Cancel stretches to 64 px | exit 0 | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113843-303957-mutate-M6.log` |
| M6b | `src/guest-pass.tsx` strips both button classes only | none expected after the probe: survived, `.band-page button` holds 48 px | exit 0 | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113944-304047-mutate-M6.log` |

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| QR gone after revoke | check:guest-pass-revoke "qr closes" | PASS | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-114201-304245-head-5ed0626-run3.log` |
| revoke asks | check:guest-pass-revoke "cancel keeps" | PASS | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-114201-304245-head-5ed0626-run3.log` |
| end date | check:guest-pass-revoke "end line date" | PASS | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-114201-304245-head-5ed0626-run3.log` |
