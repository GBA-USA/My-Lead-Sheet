# Proposed EDGE-CASES.md row for email-auth-worker

From the email-auth-worker cook (cook/email-auth-worker, PR #307, fix round dd4ab353 + ba1eaedd, Dec 27 2026). Added by CoS because the focused re-check verify at ba1eaedd found the fix round owed this row (P2 paperwork). EDGE-CASES.md ended at EC-261 and no report on any origin branch claimed EC-262 when written. Grep the id before pasting.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|---|---|---|---|---|
| EC-262 | A limit, a clean-up delete or a give-up timer can be removed (or run late) and the check stays green, because no case runs past the limit or the clock. The check must shorten the clock or push past the limit and assert what happens after it: the 11th mail in a day is refused, an expired code is deleted, a hung mail send gives up at 15 s. | PR #307 `email-auth-worker` deep verify (P2-1 10-mails-a-day delete ran after 60 min, P2-2 expired-code delete untested, P2-3 15 s give-up untested); worker email-auth limits, code purge and mail sender | check:email-auth "limits: a day", "limit rule", "code-rules: expired" and "mail-hangs" | A cook adds or changes a rate limit, a quota, a scheduled clean-up delete, an expiry or a timeout |
