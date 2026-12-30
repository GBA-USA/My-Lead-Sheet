# Account settings and request limits

Goal: improve account settings and request limits before Alpha on Sunday, Jan 3, 2027, with no new step in normal sign-in.

## What changes for a player

- Adding a phone, connecting Google or removing a way to sign in now asks for the current password first. The words are "Type your password so we know it's you."
- A player with no password sees no new screen. If their sign-in is more than 10 minutes old, they are asked to sign in again. Change password and Delete account already work this way.
- Signing in and making an account look the same as before.
- When a network runs out of room, the player reads "Lots of people are signing in on this Wi-Fi right now. Try again in N minutes."

## What was built

| Item | Change |
|---|---|
| F1 | `withProof` in worker/auth-password.ts is the one path for add, connect and remove. The last step of add and connect must come from the same sign-in that gave the password. |
| F2 | Wrong passwords count by network: an IPv4 address as it is, an IPv6 address by its /64. A typed name takes 100 wrong passwords a day from phones the account has not used. A phone the account has used has its own count of 100, so it still signs in. |
| F3 | One network can make 40 accounts an hour and start 120 passkey or Google sign-ins in 10 minutes. |
| F4 | One network can make 60 password look-ups in 10 minutes. |
| U3 | `workers_dev` is false at the top level of worker/wrangler.jsonc. Both functions reach the Worker through `env.API`, a service binding. Both envs inherit the setting, and the check reads the resolved config of each env. |

All network counts use one helper, worker/request-limits.ts. Each count is one row with an end time in the new table `request_counts`. Ended rows are cleared by the next count. Storage changes only add: that table, and the column `challenges.session_key`.

A used phone is known by its signed session cookie. After Sign out it is known by a signed `mls_device` cookie that lasts 90 days.

## Decisions to know about

- 127.0.0.1 and ::1 are exempt from the three new network limits in F3 and F4. Cloudflare does not name them as a caller. A local dev server gives every phone that address, and existing checks make many accounts there.
- The day's limit is per typed name. An account with an email and an @name has one count for each, so a full count on one says nothing about the other.
- An account with no way to sign in, which Preview makes, adds its first way with no proof because it has nothing to prove with.
- A removal that cannot happen (unknown way, or the last way) is refused before the password is asked for.
- src/data-kinds.ts was edited although the brief does not list it. The privacy page must describe the new table and cookie.
- `finishGoogle` works out its counter before it reads the Google login, so nothing waits between that read and the write.
- `passwordOwner`, `passwordCounters` and `typedText` moved from worker/directory-account.ts to worker/auth-password.ts, because `check:one-copy` caps the first file at 600 lines. It has 595.

## Changed existing check

- `check:password`: the remove-password call for an account with two ways now sends `currentKey`. The new rule needs it. No assertion changed.

## Follow-ups, not in this change

- worker/auth-email.ts:126 counts mail requests by full address. It is not an owned file. The fix is one line, `callerNetwork(c)`. Its code-try count already uses the shared /64 rule.
- The route table in worker/README.md is not updated. It is not an owned file.
- A Preview account with no way to sign in is told to sign in again when it adds a password after 10 minutes. This was so before.
- `scripts/check-password.ts:370` has a `prefer-const` lint error from an earlier change. It was left alone.

## Unproven

- A real iPhone. Safari may refuse a passkey prompt that opens after the slow password step. The confirm step keeps the worked-out key, so a second tap opens the prompt sooner.
- `CF-Connecting-IP` arriving through the service binding on Cloudflare. It is assumed. Nothing was deployed.

## Screens

Ten shots in `screens/` show the confirm step at 360, 390, 768, 1024 and 1280 px, in day and stage. The check sets the theme on the page itself, so the Look buttons behind the sheet still show Stage in the day shots.

## pstack

Loaded and read: poteto-mode, its Claude Code adapter, the Feature playbook, principle-model-the-domain, principle-test-behavior-not-implementation. The unslop and no-comments skills were read in part. No subagent ran, because this session has no Agent tool, so the Comment Sicko review was not done.

