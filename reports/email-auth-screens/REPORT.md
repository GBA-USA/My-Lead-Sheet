## HANDOFF
GOAL: On a server that sends mail, the sign-in sheet gains email sign-up, sign-in by email or @name, the code step, forgot, reset, and add or change an email. On any other server it is today's sheet, word for word.
DECIDED: Model claude-opus-5-6. after=email-auth-reset. Build PLAN 5 as written. Everything new shows only when `config.email` is true. Merge waits for the operator's review of the screenshots.
REJECTED: a link landing screen; a changed label when mail is off; a second copy of `useEscape`, `FieldCounter` or `normalizeEmail`; a password or code kept on the phone.
Ruled out: src/App.tsx, src/route.ts, src/settings.tsx, worker/, the running cooks' files, Bands files, existing checks, deploying, wrangler, any secret's value.
DONE MEANS: every evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: PLAN-email-auth.md in the cooks briefs folder, next to this brief (C:\Users\order\cooks\briefs\PLAN-email-auth.md on GBA, C:\Users\guard\cooks\briefs\PLAN-email-auth.md on CaptainAwesome; outside the repo, read only), sections 5, 6.3, 6.4.
NEEDS TERRY: none beyond the screenshot review before merge named in DECIDED.
Decisions locked: DECIDED and REJECTED above, and PLAN-email-auth.md sections 5, 6.3 and 6.4 as written.
Context budget: 250K, reason: src/account.tsx is 1,100 lines.
Changes: the sheet gains the screens of PLAN 5.1 on a mail-on server only.

## Owned files
src/account.tsx, new src/account-email.tsx, src/sign-in-methods.ts, src/account.css, src/data-kinds.ts (one phone entry), new scripts/check-email-screens.ts, scripts/verify.sh (AUTH_FAMILY), package.json (the `check:email-screens` line only).

## Required test cases
Every box of PLAN 6.3 by name. Measure the built JavaScript's gzip size at the branch point first.

## Tests the reviewer will expect
- UI widths 360/390/768/1024/1280, day and stage: `fits`, with screenshots at 390 and 1280.
- Theme tokens, 44 px hit boxes, no gradients, glows, glassy panels or card stacks.
- Bite proof: stop clearing the record on Sign out (`resume` red); remove Back from `reset` (`not-trapped` red).
- Reruns: the eight named in PLAN 6.3.

## Evidence checklist
| Objective | One proof |
|---|---|
| each walk and state works in Chrome | the four `-walk` cases, `states` |
| mail off is today's sheet | `mail-off` |
| never trapped, invite finishes | `not-trapped` |
| a reload resumes, a shared phone leaks nothing | `resume` |
| fits five widths, two themes | `fits`, screenshots |
| bundle within 8 KB gzip | both sizes |
| no deploy, no secret read | tool-log grep |

# Report: email-auth-screens, corrective retry (attempt 2), 2026-12-27

On a server that sends mail, the sign-in sheet offers email sign-up, sign-in by email or @name, the code step,
forgot, reset, and add or change an email. On any other server it is today's sheet, word for word.
Nothing was pushed, merged or deployed.
**The merge waits for the operator's review of the 40 screenshots in `reports/email-auth-screens/screens/`.**

## The two CI failures (Deep verify run 52125887337, at 06553bae)

1. **`check:song-import`: real, caused by this branch, fixed.** Its "perf 1" case caps the main script at 272.2 KB gzipped.
   The branch point was at 271.83 KB, and this branch made it 275.11 KB. The email screens are now their own script,
   fetched only when the server's config says `email: true`. The main script is 272.12 KB.
2. **`check:offline`: a crash in the test harness, not fixed here.** Chrome's debugging link answered
   `Not attached to an active page` (thrown at `scripts/chrome.ts:110`). The log has no FAIL line, so no assertion failed.
   It passed locally on the same failing source, and on the new one. Among the failed Deep verify runs in the latest 60, no other failed on it.
   I think it is a race: the check sends page commands while Chrome is swapping pages. That is my reading, not proven,
   and CI could hit it again. Both files are outside this cook's owned files, so neither was edited, and no
   reproducing case was added for it.

## What changed

- `src/account-email.tsx` (new): the email forms, their API calls, the wait words, and the record that reopens the code screen after a reload.
- `src/account.tsx`: the new steps, and `withMail`, which loads the email script. One `Field` component replaces five copies of a label and input.
- `src/sign-in-methods.ts`: two config and account fields, and `createLabel` is given only where it differs from `label`.
- `src/account.css`: two small rules, one for the code box and one so a long address wraps. No new color.
- `src/data-kinds.ts`: the `leadSheetsEmailCode` entry. The record holds no password and no code.
- `scripts/check-email-screens.ts` (new, 19 cases), its line in `package.json`, and its name in `AUTH_FAMILY` in `scripts/verify.sh`.
  Two cases are new in this retry: the main script's size, and an email script that cannot load.

## Bundle

| gzip | Branch point 961c4085 | This branch | Growth |
|---|---|---|---|
| All built .js files, bytes | 371,232 | 375,383 | 4,151 (limit 8,192) |
| Main script, KB | 271.83 | 272.12 | 0.29 (cap 272.2 in `check:song-import`) |

The first report's 372,954 and 376,230 were measured another way. Both numbers here come from one script.

## For the operator

- **The main script has 0.08 KB left under its cap.** The next feature that adds about 0.1 KB to it turns `check:song-import` red.
  The cap is in `scripts/check-song-import.ts`, which this cook does not own, so it was not raised.
- If the email script cannot load, the sheet acts as if the server could not be reached: the wall says so and offers Try again.
  If a new build has been published meanwhile, the page reloads onto it.
- If the reply to **Confirm** is lost after the server made the account, trying again says the code is wrong. The account
  exists, and signing in with that email and password works. The plan does not cover this case, and no check covers it.
- The plan says the sheet is at most 560 px wide. The real limit in `src/account.css` is 420 px. I left it.

## Choices the plan left open

- Plan 5.1 puts the email API calls in `src/sign-in-methods.ts`. They are in `src/account-email.tsx`, because anything in
  `sign-in-methods.ts` stays in the main script.
- After a reload the typed name and password are gone, so **Send again** and **Use a different email** on a sign-up go back
  to the name screen, with the address kept. For an add-an-email code, Send again goes back to that form. A reset is sent again directly.
- An add-an-email code resumes when the player opens Settings, then Account. The sheet does not open by itself, because `src/App.tsx` was off limits.
- A waiting band invite wins over a resumed add-an-email code, so the invite can finish.
- A sign-out in another tab also clears the typed address and leaves the code screen.
- With no signal and mail on, a sign-up or reset says it can't reach the server. Add or Change password keeps today's "Something went wrong".
- An email typed in the sign-in box is cleared when the player opens Create an account.

## Not done, or done another way

- `pstack:poteto-mode` could not be loaded. The Skill tool refuses it: only a person can start it. The brief was done without it.
- `package.json` has no script named `lint`. ESLint on the changed files gives 0 errors and 25 warnings.
  One `react-hooks/refs` error on the `emailParts` call is turned off on its line, with the reason: the email screens call the
  functions that read refs only from taps and submits.
- `lint:report` counts 4 files that differ from Prettier's format: `package.json`, `src/account.tsx`, `src/data-kinds.ts`,
  `src/sign-in-methods.ts`. All 4 differed at the branch point. Reformatting them would touch lines the brief does not give this cook.
- The committed screenshots are from before the split. A new set was compared with them: 31 of 40 are the same, and the other 9 differ in
  one small box each, at the "Backed up" line or the Send again countdown. I read those as the clock.
- `check:song-import` still exits 1 on this laptop. Its only red case is a speed budget that the untouched branch point also misses here.
- The full `npm run verify` was not run, as the runner rule says. CI Deep verify on Linux is still to come.
- Real mail was never sent. Every mail went to the check's local mock server.

## Open, and not something this cook can close

- **The operator's review of the 40 screenshots has not happened.** The brief makes it a gate before merge. It is not in the brief's
  evidence checklist, so it is listed here and not in the table.
- **CI Deep verify on the new head has not run**, because this cook may not push. It is the proof still needed for
  `check:song-import` perf 2 and for `check:offline` on Linux.

## EVIDENCE

Logs are in `C:/Users/guard/cooks/runs/My-Lead-Sheet_email-auth-screens_20261227-102349/tool-logs/`.

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| Each walk and state works in Chrome | `check:email-screens` exit 0, 19 cases: `sign-up-walk`, `sign-in-walk`, `forgot-walk`, `add-email-walk`, six `states` cases | PASS | 20261227-110657-193625-final-email-screens.log |
| Unit: resume rule, wait words | the two `unit` cases, same run | PASS | 20261227-110657-193625-final-email-screens.log |
| Mail off is today's sheet | `mail-off`, same run. The first round ran it against the branch point's own sheet too, with the same word list | PASS | 20261227-110657-193625-final-email-screens.log |
| Never trapped, invite finishes | `not-trapped`, same run | PASS | 20261227-110657-193625-final-email-screens.log |
| A reload resumes, a shared phone leaks nothing | the two `resume` cases, same run | PASS | 20261227-110657-193625-final-email-screens.log |
| Fits five widths, two themes | `fits`, same run; 40 screenshots in `screens/` | PASS | 20261227-110657-193625-final-email-screens.log |
| Bundle within 8 KB gzip | 371,232 before, 375,383 after | PASS | 20261227-102839-189923-build-base.log, 20261227-110309-193414-build-final2.log |
| CI failure 1: main script over its cap | `bundle` case red on the old source (275.11 KB), and `check:song-import` perf 1 green now (272.12 KB, cap 272.2) | PASS | 20261227-103709-190882-repro-bundle-size.log, 20261227-110527-193577-final-song-import.log |
| `check:song-import` as a whole | exit 1 on this laptop, for perf 2 only, a 5 s speed budget: 17.1 s here against 17.0 s on the untouched branch point, run back to back. With Google Chrome in place of Edge: 13.5 s, same single failure. CI passed perf 2 at 06553bae. Needs CI on the new head | UNPROVEN | 20261227-113311-194523-head-song-import-2.log, 20261227-113143-194491-base-song-import.log, 20261227-113550-194619-song-import-other-browser.log |
| CI failure 2: `check:offline` | exit 0 here on the new source, and on the failing source too. The CI crash was never reproduced | PASS here, cause UNPROVEN | 20261227-110418-193523-final-offline.log, 20261227-103247-190179-offline-head-1.log |
| Email script that cannot load | red on the old source, exit 0 after | PASS | 20261227-103206-190147-repro-noload.log, 20261227-105933-193025-noload-deploy-2.log |
| Build | `npm run build` exit 0 on the final source | PASS | 20261227-110309-193414-build-final2.log |
| Lint | ESLint 0 errors, 25 warnings | PASS | 20261227-110333-193461-eslint-final2.log |
| Bite proof: record kept on Sign out | `resume` red, exit 1 | PASS | 20261227-112929-194374-bite-A-resume.log |
| Bite proof: `reset` without Back | `not-trapped` red, exit 1 | PASS | 20261227-113041-194426-bite-B-not-trapped.log |
| `check:password` | exit 0 | PASS | 20261227-111052-193701-final-password.log |
| `check:ux-shell-settings` | exit 0 | PASS | 20261227-111228-193751-final-ux-shell-settings.log |
| `check:account-signout-handles` | exit 0 | PASS | 20261227-111323-193791-final-account-signout-handles.log |
| `check:ux-invite-links` | exit 0 | PASS | 20261227-111425-193846-final-ux-invite-links.log |
| `check:signin-wall` | exit 0 | PASS | 20261227-111543-193892-final-signin-wall.log |
| `check:privacy` | exit 0 | PASS | 20261227-111922-193967-final-privacy.log |
| `check:one-copy` | exit 0 | PASS | 20261227-112022-194040-final-one-copy.log |
| `check:a11y-basics` | exit 0 | PASS | 20261227-111943-194001-final-a11y-basics.log |
| Other checks that bundle the sheet | `check:save-model`, `session-probe`, `session-recover`, `session-end`, `teach`, `stage`: exit 0 | PASS | 20261227-112025-194070-final-save-model.log, 20261227-112322-194140-final-session-probe.log, 20261227-112459-194190-final-session-recover.log, 20261227-112554-194230-final-session-end.log, 20261227-112722-194280-final-teach.log, 20261227-112726-194310-final-stage.log |
| No deploy, no secret read | search of every tool call in this retry's sessions: no push, deploy or secret. Its 10 hits are read-only `gh` lookups of CI runs | PASS | 20261227-113458-194580-no-deploy-no-secret.log |
