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

# Report: email-auth-screens, 2026-12-27

On a server that sends mail, the sign-in sheet now offers email sign-up, sign-in by email or @name, the code step,
forgot, reset, and add or change an email. On any other server it is today's sheet, word for word.
Every check in the brief passes. Nothing was pushed, merged or deployed.
**The merge waits for the operator's review of the 40 screenshots in `reports/email-auth-screens/screens/`.**

## What changed

- `src/account-email.tsx` (new): the email forms, the wait words, and the record that reopens the code screen after a reload.
- `src/account.tsx`: the new steps and their wiring, all behind `config.email`. `src/sign-in-methods.ts`: the six calls and two fields.
- `src/account.css`: two small rules, one for the code box and one so a long address wraps. No new color.
- `src/data-kinds.ts`: the `leadSheetsEmailCode` entry. The record holds no password and no code.
- `scripts/check-email-screens.ts` (new, 17 cases), its line in `package.json`, and its name in `AUTH_FAMILY` in `scripts/verify.sh`.

## Bundle

| | gzip bytes of the built .js files |
|---|---|
| Branch point 961c4085, measured before any edit | 372,954 |
| This branch | 376,230 |
| Growth | 3,276 (limit 8,192) |

## Choices the plan left open

- After a reload the typed name and password are gone, so **Send again** and **Use a different email** on a sign-up go back
  to the name screen, with the address kept. For an add-an-email code, Send again goes back to that form. A reset is sent again directly.
- An add-an-email code resumes when the player opens Settings, then Account. The sheet does not open by itself, because `src/App.tsx` was off limits.
- A waiting band invite wins over a resumed add-an-email code, so the invite can finish.
- A sign-out in another tab also clears the typed address and leaves the code screen. This had a red run first, then a fix.
- With no signal and mail on, a sign-up or reset now says it can't reach the server, where the common-password list used to
  fail with "Something went wrong". The mail-off words are unchanged.

## For the operator

- If the reply to **Confirm** is lost after the server made the account, trying again says the code is wrong. The account
  exists, and signing in with that email and password works. The plan does not cover this case, and no check covers it.
- The plan says the sheet is at most 560 px wide. The real limit in `src/account.css` is 420 px. I left it.
- `lint:report` still says "format: 4 files differ": `package.json`, `src/account.tsx`, `src/data-kinds.ts`, `src/sign-in-methods.ts`. All 4 differed
  before this branch. Getting to 0 means reformatting all of `package.json` and `src/data-kinds.ts`, and the brief allows one line and one entry
  there. I kept to the brief. If you want them formatted, a separate change is safer, because other cooks add lines to `package.json` too.

## Not done, or done another way

- `pstack:poteto-mode` could not be loaded. The Skill tool refused it in session 0, and it was not offered in session 2. The brief was done without it.
- `package.json` has no script named `lint`. It has `lint:report`, a watch-only count, and `check:lint-watch`, which tests that report.
  ESLint on the changed files gives 0 errors. The branch point had 5 `no-empty` errors in `src/account.tsx`; each empty block now holds a comment.
  17 warnings remain: 8 were there before, and 9 are new, all `react-refresh/only-export-components` in `src/account-email.tsx`.
  `lint:report` counts 4 files that differ from Prettier's format. All 4 differed at the branch point. The lines this branch added to
  `src/account.tsx` are formatted; the older lines were left, to keep the diff small.
- The lint edits came after the eight reruns. They are comments and line breaks: `src/account.tsx` compiles to the same code before and after.
  `check:one-copy`, which reads the source text, and `check:email-screens` were run again.
- The full `npm run verify` was not run, as CLAUDE.md says for Windows. CI Deep verify on Linux is still to come.
- Real mail was never sent. Every mail went to the check's local mock server.
- `fits` failed twice from faults in the check itself, both fixed in the check. First it typed the new code before the reply to Send again had
  arrived (commit aa836a29). Then it asked for a sign-up mail inside the mail minute of the reset mail to the same address. The pass before
  that was slower because it took screenshots, which hid the fault. It now waits, and two full runs without screenshots passed.
- The path jail logged one WOULD-BLOCK in session 2: a `node` script that read this run's transcripts for the deploy search.
  It only read them. The search was redone with grep.
- That first search found nothing because the transcripts are UTF-16. The search in the table decodes them, counts what it
  read, and tests its own pattern. Its only hits are the search's own patterns and the check's made-up mail key.

## EVIDENCE

Logs are in `C:/Users/guard/cooks/runs/My-Lead-Sheet_email-auth-screens_20261227-083045/tool-logs/`.

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| Each walk and state works in Chrome | `check:email-screens` exit 0, 17 cases: `sign-up-walk`, `sign-in-walk`, `forgot-walk`, `add-email-walk`, five `states` cases | PASS | 20261227-093337-188569-email-screens-noshots-2.log |
| Unit: resume rule, wait words | the two `unit` cases, same run | PASS | 20261227-093337-188569-email-screens-noshots-2.log |
| Mail off is today's sheet | `mail-off` exit 0 on this branch, and exit 0 with the branch point's `account.tsx`, `account.css` and `sign-in-methods.ts`: one word list matches both | PASS | 20261227-091944-187377-restored-mail-off.log, 20261227-091735-187170-mail-off-branch-point.log |
| Never trapped, invite finishes | `not-trapped` exit 0 | PASS | 20261227-091911-187334-restored-not-trapped.log |
| A reload resumes, a shared phone leaks nothing | `resume` and `resume: a sign-out in another tab` exit 0 | PASS | 20261227-091816-187283-restored-resume.log |
| Fits five widths, two themes | `fits`, 190 screens measured. 40 screenshots in `screens/`, from the earlier run with SHOTS | PASS | 20261227-093337-188569-email-screens-noshots-2.log, 20261227-090304-186565-email-screens-final.log |
| Operator's review of the screenshots | waits for a person, before merge | UNPROVEN | `reports/email-auth-screens/screens/` |
| Bundle within 8 KB gzip | 372,954 before, 376,230 after | PASS | 20261227-083548-185863-gzip-baseline.log, 20261227-092612-188381-gzip-lintfix.log |
| Build | `npm run build` exit 0, on the final source | PASS | 20261227-092554-188345-build-lintfix.log |
| Lint | ESLint 0 errors; `check:lint-watch` exit 0; the 4 unformatted files differed at the branch point too | PASS | 20261227-092612-188403-eslint-lintfix.log, 20261227-092203-187662-lint-watch.log, 20261227-093748-188808-lint-report.log, 20261227-093722-188602-format-vs-branch-point.log |
| Bite proof: record kept on Sign out | `resume` red, exit 1 | PASS | 20261227-091608-186959-bite-A-resume.log |
| Bite proof: `reset` without Back | `not-trapped` red, exit 1 | PASS | 20261227-091653-187060-bite-B-not-trapped.log |
| `check:password` | exit 0 | PASS | 20261227-090638-186603-rerun-password.log |
| `check:ux-shell-settings` | exit 0 | PASS | 20261227-090804-186641-rerun-ux-shell-settings.log |
| `check:account-signout-handles` | exit 0 | PASS | 20261227-090855-186671-rerun-account-signout-handles.log |
| `check:ux-invite-links` | exit 0 | PASS | 20261227-090947-186701-rerun-ux-invite-links.log |
| `check:signin-wall` | exit 0, 23 of 23 | PASS | 20261227-091101-186731-rerun-signin-wall.log |
| `check:privacy` | exit 0 | PASS | 20261227-091421-186764-rerun-privacy.log |
| `check:one-copy` | exit 0 | PASS | 20261227-092619-188433-one-copy-lintfix.log |
| `check:a11y-basics` | exit 0 | PASS | 20261227-091441-186825-rerun-a11y-basics.log |
| No deploy, no secret read | grep of every shell command and file path in all three sessions | PASS | 20261227-092042-187428-no-deploy-no-secret.log |
