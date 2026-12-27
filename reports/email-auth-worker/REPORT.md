## HANDOFF
GOAL: A Worker with the mail vars makes an account from an email, a password and a mailed 6-digit code, and signs it in by email or @name. Without the vars it behaves as today.
DECIDED: Model claude-opus-5-6. after=backup-periodic-pull,timing-autoscroll-fix (package.json line only). Build PLAN 2.1-2.6, 3 and 4.6 as written. Read Resend's send-email page before writing worker/mail.ts.
REJECTED: dropping handle sign-in; unverified accounts; links; an outbox or test mode; a raw code or ticket stored; real Resend in a check; a reply that tells.
Ruled out: src/App.tsx, src/account.tsx, the running cooks' files, Bands files, forgot and reset (cook 2), deploying, wrangler, any secret's value.
DONE MEANS: every evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: PLAN-email-auth.md in the cooks briefs folder, next to this brief (C:\Users\order\cooks\briefs\PLAN-email-auth.md on GBA, C:\Users\guard\cooks\briefs\PLAN-email-auth.md on CaptainAwesome; outside the repo, read only), sections 1-3, 4.6, 6.1.
Context budget: 250K, reason: 16 files, two long.
Changes: new `POST /api/auth/email/sign-up` and `/confirm`; sign-in takes an email; `GET /api/auth/config` gains `email`. No screen changes.

# email-auth-worker

The Worker side works against a mock mail service: sign-up, the mailed code, and sign-in by email or @name. One rerun named in the PLAN is red, `account-delete`, and it is just as red at the branch point. No mail has been sent through the real Resend.

All code is in 0a437a09, and every result below is from that commit unless it says baseline. Branch point: 34432a8c. Logs are in `C:/Users/guard/cooks/runs/My-Lead-Sheet_email-auth-worker_20261226-233708/tool-logs/`.

## Fix round, Dec 27 2026

Goal: close the five test gaps the check of PR #307 found at b41c6541. All five are closed in dd4ab353. Only `scripts/check-email-auth.ts` changed. No product code changed, because the check found no product bug.

The new cases pass at b41c6541's product code, so "fails before" could not be shown on the clean head. It is shown on that product code with the checker's own bug planted. P2-5 came with no planted bug, so I made one.

| Finding | Answer | Case | With the bug planted | Log |
|---|---|---|---|---|
| P2-1, 10 mails a day | FIXED, dd4ab353, `check:email-auth` | `limits: a day` | red: "one address was sent 11 mails in a day, not 10" | 20261227-012615-170028-mutant-day-2.log |
| P2-2, expired codes deleted | FIXED, dd4ab353, `check:email-auth` | `code-rules: expired` | red: the expired address is still kept | 20261227-012503-169757-mutant-purge.log |
| P2-3, 15 second give-up | FIXED, dd4ab353, `check:email-auth` | `mail-hangs` | red: still waiting at 20 s | 20261227-012615-170030-mutant-hang-2.log |
| P2-4, held @name | FIXED, dd4ab353, `check:email-auth` | `delete` | red: 200, not `409 handle-taken` | 20261227-012615-170032-mutant-held-2.log |
| P2-5, seeded loop | FIXED, dd4ab353, `check:email-auth` | `normalizeEmail: seeded`, 20,000 inputs | red: an output that is not its own normal form | 20261227-012531-169888-mutant-norm.log |

- The P2-5 bug lowercases before NFKC and lets `LOCAL_PART` match capitals. The old table stays green with it (20261227-012531-169890-mutant-norm-old-check.log).
- That the old check stays green with the P2-1 to P2-4 bugs is the checker's result. I did not rerun it.
- The P2-3 and P2-4 bugs leave an unused name, so `tsc -p worker` stops them first. Those two runs, and the P2-1 rerun, skipped `tsc`.
- Clean code: `check:email-auth` exit 0, 23 cases (20261227-012615-170034-email-auth-final.log). `npm run build` exit 0 (20261227-012531-169891-build.log). ESLint on the file exit 0.
- `mail-hangs` runs beside the other cases. The whole check took 31 s.
- Prevention is level 4, assertions in the PR's own check. A structure or type change would have meant editing product code that is right.
- The three P3 nits were left alone, as the brief says to touch nothing else.
- Logs are in `C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-email-auth-worker-fix_20261227-012140/tool-logs/`. Everything below this section is from the first cook.

## Needs a decision

- **`check:account-delete` is not a real npm script, and its screen case is stale.** The PLAN names it, but only `scripts/check-account-delete.ts` exists, so verify and CI never run it. `check:one-copy` already prints a WATCH line about this.
  - Its 4 API cases pass. The screen case fails with "timed out waiting for the library", the same at the branch point and here.
  - Cause: the script starts the Worker with accounts required, so the sign-in wall covers the library it waits for. A scratch copy with `ACCOUNT_REQUIRED: ""` passes all 5 cases on this branch (`20261226-235902-166695-account-delete-all-wall-off.log`). The copy also left out the screenshot writes, some of which go to `/opt/cursor`, and is deleted.
  - The fix is that one setting, at `scripts/check-account-delete.ts:296`. The script, `api-session.ts` and `chrome.ts` are unchanged since the branch point.
  - I did not fix or register it: the script and any second package.json line are outside this brief. It needs either a yes to that edit or a waiver of this rerun.
- **Before this goes live,** `RESEND_API_KEY` must be set and the domain in `MAIL_FROM` verified at Resend. Until then the config says `email: false` and nothing changes for players.

## Open failures

- **`check:account-delete` was waived for this cook by CoS (Dec 27 2026, 12:15 AM ET).** It is not an npm script, and its screen case is just as red at the branch point 34432a8c; its 4 API cases pass, `check:email-auth` covers the `account_emails` delete, and a later cook fixes the script.

## Where it differs from the PLAN, or the PLAN is silent

- **User-Agent header.** Resend's docs say a request without one gets 403. `mailer` sends `rooms-worker/1.0`, and the mock refuses a request without one. With the header removed, the local Worker's mail got that 403.
- **Timeout.** `mailer` gives up after 15 s and logs `mail-failed no-answer`.
- **`account_emails` lives in `worker/directory-account.ts`,** not in `createEmailTables`. Sign-in reads it, and `scripts/sign-in-cpu.ts` builds only the account tables.
- **`resetMail` is written but unused** until cook 2, whose file list leaves `worker/mail.ts` out.
- **With mail off, both routes answer `503 not-configured`.** The PLAN says so only for sign-up.
- **A request refused with `wait` is not counted,** so the `waitMs` it names stays true.
- **Hidden characters** are dropped in `normalizeEmail` with a Unicode property, because `src/` must not import `worker/`. The check asserts it covers every character in the Worker's `HIDDEN` list.
- **Wrong tries by email and by @name count apart,** as PLAN 2.6 says.

## Bite proof

Each bug was planted alone, run with `ONLY=<case>`, and reverted. The full check passed again afterwards (`20261226-235607-166443-email-auth-after-mutants.log`).

| Planted bug | Case that went red | Log |
|---|---|---|
| Ticket dropped from the MAC (named in the brief) | `code-rules` | 20261226-235505-166239-mutant-ticket-off-mac-2.log |
| Send awaited (named in the brief) | `send-after-reply`, 1,552 ms | 20261226-235437-166129-mutant-await-send.log |
| Raw ticket stored | `stored-hashed` | 20261226-235517-166273-mutant-raw-ticket-2.log |
| No User-Agent header | `sign-up` | 20261226-235527-166307-mutant-no-user-agent-2.log |
| Taken @name not renumbered | `handle-race` | 20261226-235540-166341-mutant-no-free-handle.log |
| Email row kept on delete | `delete` | 20261226-235547-166375-mutant-no-email-delete.log |
| Taken address refused openly | `no-tell` | 20261226-235554-166409-mutant-tell-taken.log |

- The first try at three of these (`mutant-ticket-off-mac`, `mutant-raw-ticket`, `mutant-no-user-agent`) failed in the type checker, not in the case. They prove nothing and were redone.
- `code-rules` catches the first bug by recomputing the stored MAC. Swapping codes between tickets would not show it, because the row is looked up by ticket.

## Sign-in CPU per try

| Try | Branch point | 0a437a09 | Bar |
|---|---|---|---|
| Right password | 0.578 ms | 0.579 ms | 2 ms |
| Right password with an address | 0.562 ms | 0.546 ms | 2 ms |
| Unknown @name | 0.531 ms | 0.517 ms | 2 ms |

`check:password` tries @names only. CPU for a sign-in by email was not measured.

## Reruns

| Check | Exit | Log |
|---|---|---|
| `npm run build` | 0 | 20261226-234834-165606-build-1.log |
| check:password | 0 | 20261226-234921-165669-check-password.log |
| check:auth | 0 | 20261226-235106-165728-check-auth.log |
| check:guest-identity | 0 | 20261226-235126-165758-check-guest-identity.log |
| check:privacy | 0 | 20261226-235149-165788-check-privacy.log |
| check:portable | 0 | 20261226-235205-165818-check-portable.log |
| check:library-consistency | 0 | 20261226-235209-165848-check-library-consistency.log |
| check:one-copy | 0 | 20261226-235337-165937-check-one-copy.log |
| `scripts/check-account-delete.ts` | **1**, screen case only | 20261226-235243-165879-account-delete-head.log |
| The same, at the branch point | **1**, same case | 20261226-234133-165357-baseline-account-delete.log |
| All 5 cases with the wall off (scratch copy) | 0 | 20261226-235902-166695-account-delete-all-wall-off.log |
| Extra: check:account, check:sql-audit, check:edit-cleanup, check:ci-shard | 0 | 20261226-235407-166054, -235339-165966, -235349-165995, -235405-166025 |
| ESLint on the touched `.ts` files | 0 | 20261226-235719-166521-eslint-touched.log |
| `npm run lint:report` | 0 errors, 0 warnings | 20261226-235723-166550-lint-report.log |

- package.json has no `lint` script, only `lint:report`.
- ESLint pointed at all of `worker/` shows 3 errors, in `auth-google.ts` and `directory-inbox.ts`. This branch does not touch either.
- `flock` is not installed on this laptop, so the auth-family checks ran one at a time without the lock.
- `check:ci-shard` plans the new check at the 60 s default, since it has no recorded time yet.
- The full `npm run verify` was not run, as CLAUDE.md says for laptops.
- UI widths do not apply: no screen code changed.

## Process notes

- `pstack:poteto-mode` was not used. The Skill tool refused it in the first session (only the user can start it), and it was not in this session's skill list.
- The path-jail log has one WOULD-BLOCK line, at 11:56:49 PM. A `node` script of mine read the run's `stream.jsonl` to list tool calls. It did not change that file. The script counted nothing, so I deleted it with its output and used a read-only search instead.
- No deploy, push, `wrangler` command or read of a secret's value was run. Checks use made-up keys. Searching both sessions' tool calls for those commands found only my own search patterns and the `curl` reads of Resend's public docs.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| sign-up, confirm, sign-in by email or @name | check:email-auth, exit 0, 20 cases | PASS | tool-logs/20261226-234854-165636-check-email-auth-3.log |
| no reply tells | `no-tell` (17 replies compared, taken against free) and `limits` | PASS | tool-logs/20261226-234854-165636-check-email-auth-3.log |
| nothing raw stored | `stored-hashed` | PASS | tool-logs/20261226-234854-165636-check-email-auth-3.log |
| checks never reach Resend | `no-resend-host` | PASS | tool-logs/20261226-234854-165636-check-email-auth-3.log |
| old accounts unchanged | `old-accounts` (mail on, mail off), check:password exit 0 | PASS | tool-logs/20261226-234921-165669-check-password.log |
| sign-in CPU under 2 ms | highest is 0.579 ms, was 0.578 ms | PASS | tool-logs/20261226-233918-165277-baseline-check-password.log, tool-logs/20261226-234921-165669-check-password.log |
| no deploy, no secret read | no deploy or upload output in tool-logs; no such command in either session's tool calls | PASS | tool-logs/20261226-235729-166579-tool-log-deploy-grep.log |
| bite proof | both named bugs turn their case red, and 5 more | PASS | tool-logs/20261226-235505-166239-mutant-ticket-off-mac-2.log, tool-logs/20261226-235437-166129-mutant-await-send.log |
| PLAN reruns, 7 of 8 | exit 0 each | PASS | table above |
| PLAN rerun `check:account-delete` | 4 of 5 cases; the screen case is red here and at the branch point. All 5 pass in a scratch copy with the wall off | FAIL, not caused by this branch | tool-logs/20261226-235243-165879-account-delete-head.log |
| a real mail through Resend | needs the live key; ruled out here | UNPROVEN | none |
