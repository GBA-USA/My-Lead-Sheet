# Persona live join

## HANDOFF

- GOAL: A lineup player who taps a song in a live setlist joins Live on the band's song; the first-join question clearly says it is the last step and which answer is silent.
- DECIDED: claude-opus-5-6 high, budget_min 120, own worktree C:/Users/guard/cooks/wt-mls-persona-live-join, cook/persona-live-join from origin/mls-int-20261113 after #378. Follow the plan's recommendations: one rule for every lineup player. One fix round max.
- REJECTED: watching the solo band-live route, renaming Live or Dot only buttons, removing the click question.
- DONE MEANS: tests committed, named checks green; reports/persona-live-join/REPORT.md opens with this HANDOFF, names the model and pstack skills loaded, and ends with the evidence table.
- SOURCE: C:/Users/guard/cooks/persona-fixes-plan-fable-20270101/PLAN.md (read-only), sections 2, 3, 8 and 9 (Cook A). Line numbers predate #378.
- NEEDS TERRY: none beyond the answer file.

## Result

A player on the lineup who taps any song in a setlist the band is playing live now goes into Live on the band's song.
Before, the tap opened the solo sheet of the tapped song, which never followed the leader.
The first time an account joins, the question reads "Last step: click out loud, or silent (dot only)?", and the focus lands on it.

**One named check is red here: `check:song-import`, on a timing case that fails the same way on the base commit.** The other eight are green.

**The setlist's lower Live button was left alone.** This is the optional S12 part. See "S12 left out".

- Branch `cook/persona-live-join`, base `4d194065`. Product code is final at `a91a0b27`, checks at `f4eca523`. Nothing was pushed or deployed.
- Model: claude-opus-5-6, in two sessions. The first ran past its context budget and handed off.
- pstack 0.15.46 files read: poteto-mode, its Claude Code adapter, the Feature playbook, unslop, no-comments, and parts of
  principle-prove-it-works, principle-test-behavior-not-implementation and principle-laziness-protocol.
- There was no Agent tool, so no separate reviewer or comment reviewer looked at this. The author reviewed the diff.
- CI Deep verify on Linux has not run on this branch. The brief ruled out the full `npm run verify` here.

## What changed

- `src/gig-live.tsx`: a new export, `openLive(gig, solo)`. It joins the session, or runs `solo`. The click question's group takes the focus.
- `src/band-setlist-view.tsx`: a setlist row calls `openLive`.
- `src/live-banner.tsx`: the banner tells the setlist which live session this player is on the lineup of. A setlist open inside
  the band page reads the page's own list, so there is no second poll. When a list first shows the player in a session,
  the strip and the header's Live look at once.
- `src/gig-live-model.ts`: the question's words.
- `scripts/check-live-song-open.ts` is new, with one line in `package.json`.

The tap still opens the solo sheet when:

- no session is live on that setlist, or the player is not on its lineup
- the phone has no network
- the player left the session, closed its strip, or the join failed
- the phone is in a different session

The last one is not in the plan. Joining a session ends the one this phone leads, so without it a tap could end another live set. S13 covers it.

## Decisions

- **Q2.** `Q2-ANSWER.txt` did not exist at 08:04 or at 08:59 on 2027-01-01. So the one shared rule applies to every lineup player, the leader included.
- **S12 left out.** The first version sent the setlist's lower Live button into the session too. That turned six cases of
  `check:live-choice` red. Those cases need that button to open the choice sheet while a session is live, also for a leader already in it.
  The plan says to leave the button alone if an existing check pins it, so it was taken back out and no pin was changed.
  Case S12 now holds the kept behavior: the button opens its own sheet, and the session goes on. To send the button into Live later,
  `check:live-choice` has to be re-pinned first.

## Rule flips

- `scripts/check-mirror.ts`, four places (near lines 1024, 1198, 1199 and 1216): "Click out loud on this phone, or dot only?" became
  "Last step: click out loud, or silent (dot only)?". The brief asked for the new sentence. Nothing else in that file changed.

## One red run, explained

S2 at 390 failed once, before its own assertion. Mo's tap on the setlist row did nothing.
The live banner arrives with the band page's gig list and moves the rows down. With the list held back and then let go, the 63 px
row moved 112 px, and the spot it had been in held no button. 24 logged rounds without the hold never missed.
That this shift caused the one miss is inferred, because that touch was not recorded. The check now waits for the session to show
on the band page before it taps. No retry was added and no time limit was raised. Three runs of all 24 cases passed after that.
A player can hit the same shift. It was there before this branch, and it was left alone.

## Failing on purpose

- Before the change, S1 and S2 failed at 390 and 1280 and S8 passed (`red-s1-s2-s8.log`).
- With the guards removed in a scratch copy, S5, S6, S7, S9, S10, S10b, S11, S12, S13 and Q1 failed (`mutant-a.log`, `mutant-b.log`).
  S10 failed there in its setup, so it was run again with only the offline guard removed. It then failed on the solo sheet, and S5 passed (`mutant-offline.log`).
- S3, S4, S14, S15, Q2, Q3 and Q4 have no failing run of their own.

## Known limits

- A tap before the gig list or the banner's script has loaded opens the solo sheet.
- A session that ended in the last 15 s, which this phone was never in, can still be tapped as live.
- A comment at `src/personal-settings-model.ts:6` still quotes the old question. That file is not owned by this brief.

## song-import is red here, and red on the base too

REPIN-NEEDED check:song-import:916 `perf 2` is over its 5 s limit on this laptop, also at base `4d194065`. No pin was changed.

- This branch, run alone: 16.5 s. Base, run alone right after: 14.3 s. Limit: 5 s. One run each, so the 2 s gap is not a measured slowdown.
- An earlier run on this branch took 22.9 s. Two other commands overlapped it.
- Every other case passes on both, including the main script's size limit.
- The Linux CI run has to settle whether `perf 2` is green there.

## Evidence

Logs are in `C:/Users/guard/cooks/runs/my-lead-sheet_persona-live-join_20270101-080122/tool-logs/`.

| Objective | Proof | Result |
|---|---|---|
| Join from setlist; solo and guest cases preserved | check:live-song-open S1 to S15 and E, `20270101-084738-512-live-song-open.log` | exit=0 |
| First-join question and focus | check:live-song-open Q1 to Q4 and E, `20270101-085059-544-live-song-open-question.log` | exit=0 |
| The new check, all cases at once | `20270101-084437-445-live-song-open-run1.log`, `20270101-085212-603-live-song-open-run3.log` | exit=0, exit=0 |
| Existing behavior: live-banner | `20270101-084435-426-live-banner.log` | exit=0 |
| live-return | `20270101-084737-492-live-return.log` | exit=0 |
| live-choice | `20270101-082946-1940-live-choice.log` | exit=0 |
| shared-setlists | `20270101-085141-574-shared-setlists.log` | exit=0 |
| band-page-setlists | `20270101-085334-633-band-page-setlists.log` | exit=0 |
| gig-check-in | `20270101-083700-2211-gig-check-in.log` | exit=0 |
| setlist-guest-phone | `20270101-083539-2125-setlist-guest-phone.log` | exit=0 |
| mirror | `20270101-083327-2053-mirror.log` | exit=0 |
| one-copy, root tsc | `20270101-085955-2013-one-copy.log`, `20270101-085958-2041-tsc.log` | exit=0, exit=0 |
| song-import | `20270101-090100-378-song-import-rerun.log`, base `20270101-090212-411-song-import-base.log` | **exit=1** on both, `perf 2` only |
| Five screen sizes, light and dark | `joined-{360,390,768,1024,1280}-{light,dark}.png`, `question-{360,390,1024}.png` here. S15 and Q1 measure the fit. The author opened three of the 13. | saved |
