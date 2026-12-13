## HANDOFF
GOAL: After an admin revokes a guest pass its QR and link go away, Revoke asks first, and the pass end time shows its date.
DECIDED: Neon writer (agy gemini-4-neon-high; Terry t1734u, Dec 13 2:03 AM ET). The Opus judge reviews; Opus takes over after 2 Neon failures. This cook runs in the agy sandbox: no Bash outside it, npm run only, no network tools. Add only new checks; never edit an existing check (if one goes red, write REPIN-NEEDED <check>:<line> <reason> in REPORT.md and stop). UI only: no Worker change.
REJECTED: Worker or pass-rule changes; the date picker question (Claude saw none; real-phone retest, not this cook).
Ruled out: Make admin confirm (cook member-confirms); D41 (cook gig-end-first-open owns gig-view.tsx).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
STATUS (self-check fix pass 1, Opus, Dec 13 2026): pending proof runs. This commit carries the paperwork and the 44 px case; the next commit fills in the logs.
EDGE-CASES: pending row EC-163 in reports/guest-pass-revoke/EDGE-CASES-row.md (cooks/EDGE-CASES.md is outside the write jail).

## What changed
The Neon writer's two commits (3b91b83 tests first, 13a6e1b code) are unchanged. They touch only the owned files: `src/guest-pass.tsx`, the new `scripts/check-guest-pass-revoke.ts` and one `package.json` line.

- `src/guest-pass.tsx`: `endLine` adds `month: "short", day: "numeric"`, so the line reads like "Ends Sun, Dec 20, 7:00 PM". Revoke opens "Revoke this pass?" with Yes, revoke and Cancel, and sends nothing until Yes. On success the made-pass QR and link panel closes when it shows the revoked pass, and the row reads "Ended by the band". On failure the pass stays live, its QR stays up, the offline line shows and Revoke comes back.
- Fix pass 1 adds one assert to the check's width and theme sweep: every listed button (Yes, revoke and Cancel) is at least 44 px tall at each of 360, 390, 768, 1024 and 1280 px, day and stage.

No Worker, storage or SQL change. No existing check edited.

## Fix pass 1
| Finding | What was done | Fail before | Pass after |
|---|---|---|---|
| P2 paperwork, REPORT.md missing | This folder: REPORT.md, FIX-PROOF.txt, EDGE-CASES-row.md, mutate.sh and proof/paperwork.mjs | paperwork.mjs on the 13a6e1b tree: 25 FAIL, exit 1, `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113450-303580-paperwork-base-13a6e1b.log` | pending |
| P3 sweep skips 44 px | New assert in the sweep, `scripts/check-guest-pass-revoke.ts:337` | M6 below | pending |
| P3 failed revoke closes the ask | No change. It is the intended behaviour, and the check pins it (`scripts/check-guest-pass-revoke.ts:506`) | n/a | n/a |

## Bite proof
Each mutation runs in its own scratch worktree of the fix-pass head under %TEMP% (`bash reports/guest-pass-revoke/mutate.sh all`). The table is filled from those runs in the next commit.

| # | Mutation | Must turn red | Exit | Log |
|---|---|---|---|---|
| M1 | `endLine` drops `month: "short", day: "numeric", ` | "end line date" pure, "end line date" in app | pending | pending |
| M2 | revoke drops the `setView(... ? "list" : current)` line | "qr closes" | pending | pending |
| M3 | revoke closes the panel always: `setView("list")` | revoking a different pass | pending | pending |
| M4 | Revoke button calls `revoke(pass.passId)` with no ask | "cancel keeps" | pending | pending |
| M5 | revoke error handler becomes `() => {}` | offline revoke failure | pending | pending |
| M6 | `src/account.css` `.account-link` min-height 44px -> 24px | "qr closes" sweep, 44 px tap target | pending | pending |

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| QR gone after revoke | check:guest-pass-revoke "qr closes" | UNPROVEN | pending |
| revoke asks | check:guest-pass-revoke "cancel keeps" | UNPROVEN | pending |
| end date | check:guest-pass-revoke "end line date" | UNPROVEN | pending |
