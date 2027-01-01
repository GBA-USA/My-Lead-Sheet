# Setlist code guests, phone side

## HANDOFF
- GOAL: Someone not in the band scans a setlist code, types a name, follows the band's Live session, and the phone is cleaned up when the set ends.
- DECIDED: Opus (run claude-opus-5-6), branch cook/setlist-guest-phone off the origin/mls-int-20261113 tip after setlist-guest-server merges. Call POST /api/guest/setlist/open and /join, always sending claimKey on join. Reuse keepPass, dropPass and the mls_guest cookie. After join and after a reload, fetch gig/open and enter Live through one walk-in path. Words are in PLAN.md section 2. 90-minute cap, one fix round max.
- REJECTED: a second guest store; the gig page, chat, band setlists or an account pitch for a walk-in; changes to the band invite, src/links/ or the clock.
- DONE MEANS: check:setlist-guest-phone P1 to P9 green 3 runs in a row, named checks green, REPORT.md opens with this HANDOFF and ends with the evidence table.
- SOURCE: cooks\briefs\guest-pass-20261231-PLAN.md, sections 2, 4 (Phone changes), 6 and 7, plus its final ADDENDUM.
- NEEDS TERRY: none.

## Fix round, 2027-01-01
The goal was a green Deep verify on PR #378 without weakening a check. The four items are done. Deep verify will still be red on one check, `check:guest-no-account`, until its line 197 is re-pinned.

- The 3 `check:setlist-code` cases now expect the guest sheet. See Rule flips.
- A code link with a slash at the end now opens the same sheet as the link without it. The fix is one optional slash in `LANDING_PATH` in `worker/codes.ts`. The new case is P9b.
- The metronome button P4 reads now carries `data-stage="metronome"`. It is `MetronomeButton` in `src/controls.tsx`, which the Live key row draws. P4's selector is unchanged. With the button removed, P4 fails with `click: null`.
- All 250 checks ran. The results are under Full suite.

### REPIN-NEEDED: check:guest-no-account
- REPIN-NEEDED `scripts/check-guest-no-account.ts:197`: the check opens a guest invite link with a slash at the end and wants a page that does not name the gig. `LANDING_PATH` serves every kind of code link, so that link now opens the invite sheet, which names the gig. The same link without the slash already does that.

The check passes on the commit before the slash fix and fails after it. This brief allows re-pins only in `scripts/check-setlist-code.ts`, so I left it. The likely re-pin is to wait for "Join Friday at the Elks as a guest" on the slash link, as line 189 does for the `?query` link, and to delete the comment on line 193. Limiting the slash to setlist codes would keep the check green, but a retyped guest invite would still get a 404.

## What changes for people
- A signed-out phone that opens a setlist code sees the setlist, the band, a name field and **Join**. No sign-in screen shows. "In this band? Sign in" is there for members.
- If the band is not Live yet, the phone says "Waiting for The Nightcaps to start" and asks every 15 seconds while it is in view. After 2 hours it says "Still waiting? Tap Check now."
- Once in, the phone is on the leader's song, in the leader's key, with the click off and no click question. The guest can turn the click on and change the text size on their own phone. There is no key control, End, menu or way to the band's page.
- When the set ends, or 6 hours after it started, the phone says "The set is over. Thanks for playing along." It then holds no pass and no charts. A removed guest reads "The band removed you from this set."
- A guest who taps **Leave** reads "You left the set. Scan the code to come back in." The plan has no words for this, so these are mine.
- A player with an account gets **Join as** their own name. A member of the band gets the setlist, as today.

## How it is built
- `src/setlist-guest.tsx` is the sheet. `src/App.tsx` draws it straight from the kept invite, so the code survives a reload until the person joins or closes the sheet.
- `src/guest-phone.ts` keeps the pass in the existing guest store with `walkIn: true`. `askPass` asks `gig/open` where the guest stands. `walkOut` shows the words and drops the pass and charts.
- `src/gig-live.tsx` has one way in, for a join and for a reload: ask `gig/open`, then follow. The server closes a guest's socket without a reason, so the phone asks `gig/open` before it says "over" or "removed".
- `src/gig-live-model.ts` gains two strip lines: "Checking with the band…" and "No signal. Trying again…".
- `src/guest-home.tsx` gains the end screen.
- `src/App.tsx` now reads the address once after it starts to listen for changes. P8 found the bug: a walk-in's address changed before the listener was there, so the page stayed on the guest home.
- `src/App.tsx` is 422 lines, the same as the base. Its longest line is 361 characters.
- `src/pending-invite.ts` and `src/gig-view-screen.tsx` needed no change.

## What the checks caught
- **A guest stranded on the band's chart.** If the set ended after the phone had the charts but before it reached the band's room, the room refused the phone and the phone stayed on "Syncing" with the chart up. P7 failed on this once by chance. P3c now forces it: red before the fix, green after. The fix is in `src/gig-live.tsx`.
- **Light screens that were dark.** The first version of this check asked the browser for a light screen, but the app uses its own Stage and Day setting. The light and dark shots were the same picture. The check now sets Day and asserts that the page is light.
- **The address read too early.** P8 found it, described above.

## What to know before merging
- A signed-in player who is not in the band and uses the scanner inside the app still gets today's refusal. That code is in `src/bands.tsx`, which this brief does not own. The phone's own camera works.
- A player with an account who reopens the app at My Songs during the set is not taken back into Live. A reload of the Live page is. Scanning again also works.
- If the browser loses the guest cookie during a set, a reload says the set is over. Scanning again lets them back in.
- P7 also timed out once, early on, waiting for **Join as Dana Reed**. The words were on the screen when the error was written. It has passed every run since, and I have no proven cause. Load is my guess.
- A tempo the guest sets on their own phone stays saved under that band song after the set. I read this in the code and did not test it.

## Rule flips
| Check | Old assertion | New assertion | Why |
|---|---|---|---|
| `check-setlist-code.ts`, a tampered, expired or stopped code | The app says "This code was stopped. Ask for a fresh one." in `.bands-sheet` | The app says "This code was reset. Ask the band for a new one." in `.setlist-guest-sheet`. It still must not name the setlist. Every tampered, expired and stopped refusal is unchanged. | The guest sheet opens the code now |
| `check-setlist-code.ts`, a signed-out visitor | The sign-in wall with no close button, and no band or setlist name | The name sheet, titled "Friday set · The Blue Notes", with a name field and "In this band? Sign in". No sign-in wall, no app behind it and no song titles. That link opens the sign-in, and signing up lands on "Join as Pat Lee". | The plan asks for no sign-in |
| `check-setlist-code.ts`, a signed-in player outside the band | The phone says the setlist belongs to a band you're not in, and names neither | The button reads "Join as Pat Lee" under the setlist and band names, with no song titles. The four server refusals are unchanged. | The plan lets them join |

The second and third cases have new names, because the old names described the old screens. In the new check, P9b is added and a comment that said the slash gets a 404 is gone.

In the first round, two things changed in the new check after its first red run. P4 no longer bans the tempo readout, which every follower has. It presses Faster and asserts that the band's Live did not change. P7 reads the player's bands from `GET /api/bands`.

## Full suite
`scripts/verify.sh` ran all 250 checks on commit 279bec88. To save time it ran as two lanes, each in its own scratch worktree with Linux line endings, and then song import alone. The first two lane runs were stopped at a 2-hour limit, and two more runs did the checks that were left. Git Bash has no `flock`, so a stand-in ran the command without a lock. All the sign-in checks were in one lane. Only this report changed after that commit.

239 passed and 11 failed. Each failure except `guest-no-account` ran once more with no other check beside it.

| Check | First run | After |
|---|---|---|
| guest-no-account | FAIL, line 197 | Caused by the slash fix, REPIN-NEEDED above |
| song-import | FAIL, perf 2, 14.3 s against a 5 s limit | FAIL again at 14.6 s. It also fails on 9d6fdc28, before this round, at 22.9 s. |
| plan-docs | FAIL, Git Bash's `tar` cannot read a `C:` path | PASS with Windows' own `tar` |
| ux-sheet-controls-save | FAIL, Windows cannot start `node_modules/.bin/tsc` | PASS in a scratch copy that starts `tsc` through node |
| links, mirror, live-return, live-session-menu, message-alerts, band-members-menu, learned | FAIL. Six were timeouts or timing limits. band-members-menu failed on "refused-kind: the list was read again". | PASS alone |

`check:band-song-open` passed on its first try.

## Named checks, first round
All ran on this branch with #376 merged in. Two lanes ran at once, next to another cook's checks.

| Check | Result |
|---|---|
| guest-no-account, signin-wall, metronome-start, live-session-menu, settings-panel, sync-cook4a-room-clock, build, portable | PASS, first run |
| one-copy | PASS. The first run was red, because it reads one import per line and the new sheet shared a line. The sheet now has its own line. The bundle before and after differs only in its build id. |
| guest-reminders, guest, guest-keep, join-links, links, ux-invite-links, tab-retire, stage, key-control-findable (not in the brief) | PASS, first run |
| mirror (not in the brief) | PASS on its one rerun, alone. The first run failed cases 2 and 10, which time real seconds across four browsers. |
| setlist-code (not in the brief) | FAIL on 3 cases, re-pinned in the fix round |

An earlier `check:metronome-start` run failed A2 and A8 beside another browser check. It has passed twice since, once alone.

The main script grows by 2.8 KB gzipped, from 270,093 to 272,877 bytes. The budget is 15 KB.

## Bite proof
Each of the 13 cases was run against one broken line of app code in a scratch worktree, and failed on its own assertion. The list is in `tool-logs/bites.log`. Three first tries proved nothing and were replaced: P3 failed on a different assertion than planned, and P3b and P9 still passed. For P3 and P3b, two paths do the same cleanup, so the break moved to the function both use.

The fix round adds three. With the metronome button removed, P4 fails. With the slash refused, P9b fails. With the reset words, the sign-in link and the **Join as** label broken, each re-pinned `check:setlist-code` case fails on its own assertion.

## Time
The first round ran past the 90-minute cap. It used one fix round, for the guest stranded on the chart.

## Not proven here
- A scan with a real iPhone or Android phone.
- Deep verify on this commit. The branch is not pushed, and CI on Linux is the gate.

## Skills
The fix round loaded poteto-mode, its bug fix playbook, the Claude Code adapter, unslop, technical-writing, prove-it-works, test-behavior-not-implementation and fix-root-causes. Prove it works is why the slash case opens a real code in the browser as well as asking the Worker.

The first round loaded from pstack: poteto-mode, its feature playbook and the Claude Code adapter, no-comments, unslop, technical-writing, and the leaves prove-it-works, test-behavior-not-implementation and fix-root-causes.
- Prove it works: in the first round, the slash was tested against the real Worker with a real code, after a made-up code gave an answer that proved nothing.
- Test behavior, not implementation: each bite proof breaks something a guest can see, and the case has to fail on that.
- Fix root causes: P7's timeout on "the set is over for Dana" was traced to the refused room line and fixed there. It was not put down to load.
- no-comments asks for a separate reviewer agent, and this session cannot start one. I read the diff's comments myself. `/deslop` is not installed here.

## Evidence
First-round logs are in the run folder `my-lead-sheet_setlist-guest-phone_20261231-214035`. Rows marked 2 are in `my-lead-sheet_setlist-guest-phone_20270101-004710`.

| Objective | Proof | Result | Log |
|---|---|---|---|
| Scan, join, wait, follow, end, cleanup | check:setlist-guest-phone, 13 cases, 3 runs in a row in two halves. P1 and P2 ran 3 more times after the light theme was corrected. | PASS | tool-logs/setlist-guest-phone.log |
| Each case can fail | 13 bite proofs | PASS | tool-logs/bites.log |
| Readable at 360, 390, 768, 1024 and 1280, light and dark | 40 shots, with width and 44 px asserted at each. I opened 9 of them. | PASS | reports/setlist-guest-phone/*.png |
| Wall, existing guests and Live sync untouched | the checks the brief names | PASS | tool-logs/gates.log |
| A real iPhone and a real Android scan | none | UNPROVEN | none |
| 2. Three setlist-code cases match the new behavior | check:setlist-code, red before, green after, and each re-pinned case broken once | PASS | tool-logs/setlist-code.log |
| 2. A slash after the code opens the sheet | P9b, 404 before the fix and the same sheet after | PASS | tool-logs/slash.log |
| 2. stage-selectors is green and P4 still bites | check:stage-selectors, and P4 with the button removed | PASS | tool-logs/stage-selectors.log |
| 2. Full suite | scripts/verify.sh, 250 checks: 239 pass, 11 fail. 9 of the 11 pass on a follow-up run. | FAIL on guest-no-account (REPIN-NEEDED) and song-import (slow on this laptop before this round too) | tool-logs/full-suite.log |
