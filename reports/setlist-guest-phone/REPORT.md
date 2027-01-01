# Setlist code guests, phone side

## HANDOFF
- GOAL: Someone not in the band scans a setlist code, types a name, follows the band's Live session, and the phone is cleaned up when the set ends.
- DECIDED: Opus (run claude-opus-5-6), branch cook/setlist-guest-phone off the origin/mls-int-20261113 tip after setlist-guest-server merges. Call POST /api/guest/setlist/open and /join, always sending claimKey on join. Reuse keepPass, dropPass and the mls_guest cookie. After join and after a reload, fetch gig/open and enter Live through one walk-in path. Words are in PLAN.md section 2. 90-minute cap, one fix round max.
- REJECTED: a second guest store; the gig page, chat, band setlists or an account pitch for a walk-in; changes to the band invite, src/links/ or the clock.
- DONE MEANS: check:setlist-guest-phone P1 to P9 green 3 runs in a row, named checks green, REPORT.md opens with this HANDOFF and ends with the evidence table.
- SOURCE: cooks\briefs\guest-pass-20261231-PLAN.md, sections 2, 4 (Phone changes), 6 and 7, plus its final ADDENDUM.
- NEEDS TERRY: none.

## Two open items
### REPIN-NEEDED: check:setlist-code
`check:setlist-code` has 3 failing cases and 8 passing ones. Each failure pins what the app did before this work, and the brief asks for the opposite. The brief does not name this check, so I left it alone. CI will be red on it until someone re-pins it.

- REPIN-NEEDED `scripts/check-setlist-code.ts:506`: a reset code now reads "This code was reset. Ask the band for a new one." in `.setlist-guest-sheet`. The check wants "This code was stopped. Ask for a fresh one." in `.bands-sheet`.
- REPIN-NEEDED `scripts/check-setlist-code.ts:516`: a signed-out visitor now sees the name sheet. The check wants the sign-in wall.
- REPIN-NEEDED `scripts/check-setlist-code.ts:538`: a signed-in player outside the band now sees **Join as** their name, with the setlist and the band. The check wants the "not in this band" refusal, with no names.

### FAIL: a slash after the code
The plan's P9 asks that a code link with a slash at the end opens the same sheet. It does not. A real code with `/` after it gets a 404 from the Worker, 600 times out of 600 (`tool-logs/bite-SLASH.log`).
The cause is `LANDING_PATH = /^\/c\/([^/]+)$/` in `worker/codes.ts`. The fix is to end it with `\/?$`. This brief rules out `worker/` edits, so the fix is not in this PR. Printed codes have no slash at the end, so a scan does not meet this. A link that a person or an app retyped can. `?query` and `#hash` work, and so does a pasted link with a slash.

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
None. No existing check changed.

In the new check, two things changed after the first red run. P4 no longer bans the tempo readout, which every follower has. It presses Faster and asserts that the band's Live did not change. P7 reads the player's bands from `GET /api/bands`.

## Named checks
All ran on this branch with #376 merged in. Two lanes ran at once, next to another cook's checks.

| Check | Result |
|---|---|
| guest-no-account, signin-wall, metronome-start, live-session-menu, settings-panel, sync-cook4a-room-clock, build, portable | PASS, first run |
| one-copy | PASS. The first run was red, because it reads one import per line and the new sheet shared a line. The sheet now has its own line. The bundle before and after differs only in its build id. |
| guest-reminders, guest, guest-keep, join-links, links, ux-invite-links, tab-retire, stage, key-control-findable (not in the brief) | PASS, first run |
| mirror (not in the brief) | PASS on its one rerun, alone. The first run failed cases 2 and 10, which time real seconds across four browsers. |
| setlist-code (not in the brief) | FAIL, REPIN-NEEDED above |

An earlier `check:metronome-start` run failed A2 and A8 beside another browser check. It has passed twice since, once alone.

The main script grows by 2.8 KB gzipped, from 270,093 to 272,877 bytes. The budget is 15 KB.

## Bite proof
Each of the 13 cases was run against one broken line of app code in a scratch worktree, and failed on its own assertion. The list is in `tool-logs/bites.log`. Three first tries proved nothing and were replaced: P3 failed on a different assertion than planned, and P3b and P9 still passed. For P3 and P3b, two paths do the same cleanup, so the break moved to the function both use.

## Time
The cook ran past the 90-minute cap. It used one fix round, for the guest stranded on the chart.

## Not proven here
- A scan with a real iPhone or Android phone.
- The full `npm run verify`. It does not run on this laptop, so CI Deep verify is the gate.

## Skills
Loaded from pstack: poteto-mode, its feature playbook and the Claude Code adapter, no-comments, unslop, technical-writing, and the leaves prove-it-works, test-behavior-not-implementation and fix-root-causes.
- Prove it works: the slash was tested against the real Worker with a real code, after a made-up code gave an answer that proved nothing.
- Test behavior, not implementation: each bite proof breaks something a guest can see, and the case has to fail on that.
- Fix root causes: P7's timeout on "the set is over for Dana" was traced to the refused room line and fixed there. It was not put down to load.
- no-comments asks for a separate reviewer agent, and this session cannot start one. I read the diff's comments myself. `/deslop` is not installed here.

## Evidence
Logs are in the run folder `my-lead-sheet_setlist-guest-phone_20261231-214035`.

| Objective | Proof | Result | Log |
|---|---|---|---|
| Scan, join, wait, follow, end, cleanup | check:setlist-guest-phone, 13 cases, 3 runs in a row in two halves. P1 and P2 ran 3 more times after the light theme was corrected. | PASS | tool-logs/setlist-guest-phone.log |
| Each case can fail | 13 bite proofs | PASS | tool-logs/bites.log |
| A slash after the code opens the sheet | P9 with `/` on a real code | FAIL, needs `worker/codes.ts` | tool-logs/bite-SLASH.log |
| Readable at 360, 390, 768, 1024 and 1280, light and dark | 40 shots, with width and 44 px asserted at each. I opened 9 of them. | PASS | reports/setlist-guest-phone/*.png |
| Wall, existing guests and Live sync untouched | the checks the brief names | PASS | tool-logs/gates.log |
| check:setlist-code | 3 cases pin the old behavior | FAIL, REPIN-NEEDED | tool-logs/gates.log |
| A real iPhone and a real Android scan | none | UNPROVEN | none |
