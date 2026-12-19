/pstack:poteto-mode

## HANDOFF
GOAL: Signed-in players can only reach real rooms they belong to, chat and friend requests have sane limits, invisible or direction-flipping characters cannot hide or disguise text, and a band's gig pack and cached charts stay that band's.
DECIDED: Hard gate (room permissions, Worker data path). (1) A socket or chat call to a room with no band meta, no DM pair and not the caller's own room is refused `no-room` 404 (today room-members.ts:45-46 lets any signed-in player into a room with no meta, and `authorizeRoom` directory-account.ts:518-522 checks only the session). (2) Chat send (directory-inbox.ts:247 on) and friend requests get a per-user limit in the Directory: 30 chat messages per minute per room and 20 friend requests per hour; over it `slow-down` 429 with `waitMs`. (3) Chat text and setlist/song titles drop zero-width characters and bidi controls (the set in `HIDDEN`, worker/directory-account.ts:106; never U+200D, which joins emoji) on the server before storing; a message that becomes empty is refused `bad-request`. Display names were cleaned in PR 259; reuse that helper. (4) Phone gig packs are keyed by band id plus gig id, not gig id alone (gig-pack.ts:77-80 already checks band on read); old keys are read once and rewritten under the new key. (5) The band song page reads a cached chart only when the cached owner matches the signed-in account (phone-db.ts:181-195); otherwise it fetches.
REJECTED: blocking Unicode letters or emoji; a global rate limit; deleting old gig packs.
Ruled out: session revocation (session-security, merged before this); guest access (guest chain, merged before this).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET4 V4-8, V4-9, V4-11, V4-12, V4-13 at 5107f3c (V4-13 unconfirmed: reproduce it first and say in REPORT whether it was real; if it does not reproduce, the "chart owner" case stays as a guard: name the mutation that turns it red instead of a red run on the old code).
NEEDS TERRY: none.
Context budget: 250K, reason: five small server and phone fixes.
Changes: new refusals `no-room` and `slow-down`; gig pack storage key changes (with a one-time move).

## Owned files
worker/room-members.ts, worker/directory-account.ts (`authorizeRoom` only), worker/directory-inbox.ts, worker/directory-friends.ts, worker/refused.ts, worker/room-library.ts (the title and setlist-name checks at :660, :663, :681, :756 only), `HIDDEN` moved from worker/directory-account.ts:106 to one exported home that both files import, src/gig-pack.ts, src/phone-db.ts, src/data-kinds.ts, new scripts/check-abuse-hardening.ts, package.json (one line).

## Required test cases
- Socket and chat to a made-up room name: `no-room`; to the caller's band, DM and own room: allowed.
- 31st chat message in a minute: 429 with `waitMs`; the 30th works; another user is not slowed.
- Chat "a\u200Bb" stores "ab"; a message of only U+200B is refused; an RLO in a setlist title is dropped.
- Two bands with the same gig id: each phone keeps its own pack; an old gig-id-only pack is moved once.
- Cached chart with another owner: not shown, fetched instead.
### Tests the reviewer will expect
- A seeded loop of 500 random strings with mixed invisible and normal characters through the clean helper; print the failing seed.
- Also run: build, check:chat, check:friends, check:gig-pack-band, check:band-chart-room, check:display-name-clean, check:guest, check:sql-audit, check:privacy, check:one-copy.
- Bite proof per fix.

## Evidence checklist
| Objective | One proof |
|---|---|
| only real rooms | check:abuse-hardening "made-up room" |
| chat and friend limits | check:abuse-hardening "slow down" |
| invisible characters dropped | check:abuse-hardening "invisible" |
| packs keyed by band and gig | check:abuse-hardening "same gig id" |
| cached chart owner check | check:abuse-hardening "chart owner" |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/abuse-hardening worktree off origin/mls-int-20261113, after session-security and the guest chain (signin-guest-identity, -week, -keep) have merged. Before starting, read context/INDEX.md (read only) and open only what this job needs. Never push to mls-int or main, never deploy, run wrangler, or touch Live, Brian's repo or Cloudflare Access. No secrets. Parameterized SQL only; a new column or table is added only when missing, no row rewritten, down path in REPORT. Theme tokens only, 44 px hit boxes, one line at 360 px, light and dark; no gradients, glows, glassy panels or card stacks; screen words through the messages map, no internal labels. Commit the new check first; each case red on the old code by name, then green 3 runs. Never remove, skip or loosen an existing check; re-pin only the assert your change forces, each logged under Rule flips in REPORT; any other red check: `REPIN-NEEDED <check>:<line> <reason>` and stop. If the code raises a product question, write it in QUESTIONS.md, commit, and stop. Named checks only. Report: reports/abuse-hardening/REPORT.md (HANDOFF first, EVIDENCE table last) plus reports/abuse-hardening/EDGE-CASES-row.md.
