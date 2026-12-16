/pstack:poteto-mode

## HANDOFF
GOAL: Accounts are simply required: the setting that could turn the wall off is gone from the Worker, the phone and the checks, so there is one mode and no way back to the no-account app.
DECIDED: Opus high (sign-in). Removed: the `ACCOUNT_REQUIRED` var (`worker/index.ts` `Env`, `worker/wrangler.jsonc`, `worker/README.md`), the `accountRequired` field in `GET /api/auth/config` and in the `401` of `GET /api/me`, the `leadSheetsAccountRequired` key, its first-launch write and every read of it in src/account.tsx (the `LIBRARY_KEY` import goes with them if nothing else there uses it), the field on `AuthConfig` and `ApiError` in src/sign-in-methods.ts, the key's line in src/data-kinds.ts, the default and the `""` override in `startApi`. A phone that still holds the old key has it removed at launch (one `removeItem`, so no stale "0" lingers; nothing reads it). The walled rule becomes: no account mark, no live guest pass, no guest invite waiting. The "Checking…" hold on a new phone's first launch stays, now waiting only for the no-mark probe. An older cached app that still reads the field gets no field and keeps its stored answer: "1" on every phone that was online while the wall was live. A phone that still holds "0" (not online once since signin-wall-on went live) keeps the old app only until this build loads and removes the key.
REJECTED: leaving the var "for emergencies" (two modes is what this cook ends); changing what a walled phone sees; touching session-end handling or the guest path.
Ruled out: the signed-out screens in other src files (cook signin-screens-cleanup); Preview's `PREVIEW_OPEN_ACCESS` and `usePreviewEntry` (plan section 9 Q5 decides them, not this cook).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md section 4.2 (order of life); the REPORT of cook signin-wall (it lists every place the setting is read).
NEEDS TERRY: Terry's word that the wall is live and staying. Do not start until CoS writes it here.
Context budget: 250K, reason: 10 files, App.tsx net-zero, 6 checks.
Changes: no screen changes. The Worker var, the two reply fields and the phone key are removed.

## Owned files
worker/directory-account.ts, worker/index.ts, worker/wrangler.jsonc, worker/README.md, src/account.tsx, src/App.tsx (only if it reads the mode), src/sign-in-methods.ts, src/data-kinds.ts, scripts/api-session.ts, scripts/check-signin-wall.ts.

## Rule flips
In scripts/check-signin-wall.ts (written by cook signin-wall, extended by signin-wall-on), these cases pin the switch and go: "off" (not required: nothing changes), "in use, off" (a phone already in use is never walled while the setting is off: there is no off), "no answer" (a brand-new phone with no answer is walled and opens at the next `false`: there is no `false`; keep its offline half inside "no signal"), "second launch" (the first-launch answer is written once: nothing is written now; keep its two launches as a step of "new phone", walled both times), "launch table" (it shrinks to the rows that are left: a phone with no mark is walled whatever it stores and whatever the reply), "config" (the var in the test and production blocks), and the step in "new phone" that flips the setting while a no-account phone is in use. Every other case keeps its name and asserts. Checks that pass `ACCOUNT_REQUIRED` to `startApi` themselves (the 43 files of the four flip cooks, found with `grep -l ACCOUNT_REQUIRED scripts/check-*.ts`): the extra var is harmless once the Worker ignores it, so do not edit them; list the count in REPORT for a later tidy cook. scripts/check-ux-preview-entry.ts 148-200 and its case at :201 pass `ACCOUNT_REQUIRED: ""` for Preview on: whether those cases still make sense is plan section 9 Q5; if they turn red here, `REPIN-NEEDED` and stop. scripts/check-session-probe.ts (case names at 66-76) stubs `accountRequired: true` in its `401` (cook signin-flip-account): harmless, leave it. scripts/check-privacy.ts compares the stored-keys list with src/data-kinds.ts: removing the key's line and its reads together keeps it green. Storage keys to grep in every check before you finish: `leadSheetsAccountRequired`. Anything else red: `REPIN-NEEDED <check>:<line> <reason>` and stop.

## Required test cases
- A new phone: the hold, then the sign-in screen, exactly as before this cook (the page text and the control sizes at 360 and 1280 px equal the base's).
- A phone carrying `leadSheetsAccountRequired` "0" from before: walled, and the key is gone after the first launch.
- `GET /api/auth/config` and the `401` of `GET /api/me` carry no `accountRequired` (read the bodies).
- A guest invite and a live guest pass on a new phone: never the sign-in screen.
- One launch request for a phone with no account: still exactly one `GET /api/me`.
- A grep of src/, worker/ and scripts/api-session.ts for `ACCOUNT_REQUIRED`, `accountRequired` and `leadSheetsAccountRequired`: only the launch `removeItem` remains.
### Tests the reviewer will expect
- UI: no-behaviour-change proof for a walled phone at 360/390/768/1024/1280 px, light and dark: the screens of check:signin-wall "screens" are equal on the base and on the head.
- Bite proof: put the "0" read back and show the "old key" case red.
- Also run: build, check:signin-wall, check:session-probe, check:session-end, check:privacy, check:portable, check:metronome-start.

## Evidence checklist
| Objective | One proof |
|---|---|
| one mode: the setting is gone everywhere | the grep in REPORT (only the launch `removeItem`) |
| a stale "0" cannot reopen the old app | check:signin-wall "old key" |
| the wall is unchanged for a new phone | check:signin-wall "new phone" and "screens" |
| guests still never walled | check:signin-wall "guest invite" and "guest pass" |
| replies carry no field | check:signin-wall "replies" |
| privacy page matches the keys | check:privacy |
| App.tsx net-zero | check:metronome-start G1 |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/signin-wall-cleanup worktree off origin/mls-int-20261113, after signin-wall-on has merged and the wall is live. Before starting, read context/INDEX.md (your laptop's cooks\context\INDEX.md, read only) and open only what this job needs. Never push, deploy, run wrangler, or touch Live, main, Brian's repo or Cloudflare Access. No secrets. No screen is touched in this cook; if one must be, stop and say so (theme tokens only, 44 px hit boxes, no gradients, glows, glassy panels or card stacks would apply). Commit the check changes first; the new "old key" and "replies" cases red on the old code by name, then green 3 runs. Re-pin only the Rule flips sites above, each logged under Rule flips in REPORT; any other red check: `REPIN-NEEDED <check>:<line> <reason>` and stop. App.tsx net-zero: check:metronome-start G1; no App.tsx line over 372 characters (measure on LF). If the code raises a product question, write it in QUESTIONS.md, commit, and stop. Named checks only, through `q`. Report: reports/signin-wall-cleanup/REPORT.md.
