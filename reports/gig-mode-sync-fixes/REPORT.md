## HANDOFF
GOAL: In live Gig Mode every player with the beat dot on sees a pulse synced to the shared click; a band member who joins by invite mid-gig can get in; the phone top bar keeps key and BPM; entry leaves "Syncing" fast without flashing the wrong song; live-gig and leader-drop status text stays accurate.
DECIDED: Model claude-opus-5-6. after=email-auth-screens. The signed-out invite that makes a passwordless preview account is sign-in work; leave it. Stage ergonomics (auto-scroll persistence, in-gig roster, quick transpose/Nashville) await Brian's call; leave them.
REJECTED: a dot on the phone's own clock; auto-adding every band member; a dot when the indicator is off.
Ruled out: account, sign-in and preview-enter files, Bands files, deploying, any secret's value.
DONE MEANS: every evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: origin/mls-int-20261113 at 34432a8c or later. Dec 26 Preview Gig Mode tests.
NEEDS TERRY: none. The stage ergonomics items wait on Brian and are left out.
Decisions locked: DECIDED and REJECTED above, and the four findings below as written.
Context budget: 250K, reason: about 12 owned files across src/ and worker/, one new check.
Changes: the four fixes under Findings and fixes; no other product change.

# gig-mode-sync-fixes: report, 2026-12-27

All four fixes are in. The new check passes 22 of 22 cases, and so do the six named reruns. Nothing was pushed or deployed.
Two older checks still pin what the brief changes, and CI will show them red. See "Needs a decision".

## What changed

1. **Beat dot.** On the gig stage the dot follows the band's shared click, worked out from band time, for the leader and members. It clears on Stop and on a song change, and never shows with the indicator off. A player with sound on and the dot off still sees the speaker pill, so one tap can bring the dot back.
2. **Late join.** A member not on a live gig's lineup sees "Ask to join tonight's lineup". The leader and the admins get "Let in" and "Not now". Let in adds only that member, and only after they asked. Nobody already playing downloads again. Non-members stay refused.
3. **Top bar, Syncing, song 1.**
   - Under 600 px the title has its own line, so position, key and BPM are whole at 360 and 390 px. A key over 18 characters is cut with an ellipsis.
   - Syncing lasts about 1.1 s. It was 12.1 s at the base with no direct path.
   - A reload shows the band's last song, or no chart until the leader's song arrives. That wait stops after 10 s, so a phone with poor signal still gets a chart.
4. **Status text.** The live gig page says "The gig is live. The leader moves the songs." News from the leader clears "isn't answering" and "dropped" in about 0.2 s.

## Why Syncing took so long

The 8 pings were not the slow part. They take about 1 s. The phone opened its server link only after the direct try had failed, 8 s in. Also, the first direct connection a Chrome page makes held it still for about 3 s on this laptop.

Now a server link stands in from the start and feeds only the clock, and the direct try starts once that clock is good (1.5 s at most). A direct link takes over when it opens. The rule of 8 pings is kept.

Sync got stricter. A trace found that 8 pings taken around that freeze gave a clock 245 ms off while the strip said synced. A clock is now served only when its 8 fastest pings agree within 20 ms, or after 24 pings on a route that never settles. Case S3 holds this, and it is red at the base. In check:mirror the followers are 0.1 to 1.2 ms off the leader at the song change. The base was 31.9 ms off.

## Needs a decision

- **check:gig-corners is red on 7 lines (T2, H1, H4), because of the brief.** It wants the 360 px title to be exactly "10/12", the leader's title wider than a member's, and the gig bar as tall as a plain song's. A title on its own line breaks all three: the gig bar is 80 px on a phone and a song's is 56. The file is not in this brief's list, so it was not edited. Its cases need updating to the new title, or CI Deep verify stays red.
- **check:links case 1 is red on this laptop.** It wants a Wi-Fi link within 5 s. The branch took 8.8 s in the last run and 4.6 to 7.9 s in others. The base took 5.0, 5.0 and 6.2 s, so it misses too, but the branch is about 1 s later because the direct try waits for the clock. The rest is two 3 s Chrome freezes. Players are already synced by then. Not tested on Linux or on a phone.

## Also red here, and red at the base

- check:mirror cases 9, 3 and t739u fail on both. Case 9 has the same words on both, "Out of sync · fixing". The base also fails case 1, which passes here.
- check:song-import perf 2, a 5 s speed budget. Perf 1, the main script's size, passes. The base result for perf 2 is from reports/email-auth-screens/FIX-PROOF.txt; it was not run again here.

## Limits

- Everything ran in desktop Chrome. No real phone was used.
- A player let in mid-gig is not added to the live lineup that hand-off reads, so they probably can't be handed the lead that night. Not tested.
- The gigs table has a new nullable column, `asks`. src/data-kinds.ts describes that table to players and does not mention it; the file is outside the brief.
- `src/gig-view-screen.tsx` is new and not in the owned list. The gig view moved there and loads as its own script, because the main script had gone over its size cap.
- src/stage-bar.tsx needed no change.
- The poteto-mode skill refused to load, since only a person can start it, so the work followed the brief without it.
- package.json has no lint script. `tsc --noEmit` is clean.

Screenshots are in `screens/`: 360, 390 and 1280 px, day and stage.

## EVIDENCE

Logs are in C:/Users/guard/cooks/runs/My-Lead-Sheet_gig-mode-sync-fixes_20261227-125540/tool-logs/

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| Dot follows the shared click | D1 to D4: on during Count in for leader and member, median 3.7 ms apart; off after Stop, after a song change, and with the indicator off. `screens/*-count-in-*` | PASS | 20261227-151934-198947-fin2-gig-mode-sync-fixes.log |
| Late member admitted | L1 to L5: asks, leader admits in one tap, enters; an admin admits a second; outsider refused. `screens/late-*`, `leader-lineup-ask-*` | PASS | 20261227-151934-198947-fin2-gig-mode-sync-fixes.log |
| Top bar readable | T360, T390, T768, T1024, T1280, leader and member | PASS | 20261227-151934-198947-fin2-gig-mode-sync-fixes.log |
| Syncing under 3 s | S1: 1132 ms, was 12119 ms; S2 stays synced as the direct link takes over | PASS | 20261227-151934-198947-fin2-gig-mode-sync-fixes.log, 20261227-132927-195696-base-red.log |
| Sync not loosened | S3 passes, red at the base; clock error at the flip 1.15 ms or less, 31.85 at the base | PASS | 20261227-153742-199648-fin2-mirror.log, 20261227-153256-199556-base-s3.log, 20261227-142959-197625-base-mirror.log |
| No song 1 flash | R1 (reload on song 3) and R2 (first open) | PASS | 20261227-151934-198947-fin2-gig-mode-sync-fixes.log |
| Live-gig and leader-drop text accurate | G1, G2, B1 (cleared in 187 and 201 ms). `screens/member-live-page-*` | PASS | 20261227-151934-198947-fin2-gig-mode-sync-fixes.log |
| New check red at the base | 17 of the first 21 cases red (G1, T768, T1024, T1280 pass there); B1 red for the right reason when run alone; S3 red | PASS | 20261227-132927-195696-base-red.log, 20261227-133204-195779-base-b1.log, 20261227-153256-199556-base-s3.log |
| check:gig | exit 0 | PASS | 20261227-152253-199056-fin2-gig.log |
| check:ux-gig-view | exit 0 | PASS | 20261227-152256-199121-fin2-ux-gig-view.log |
| check:gig-check-in | exit 0 | PASS | 20261227-152435-199193-fin2-gig-check-in.log |
| check:metronome | exit 0 | PASS | 20261227-152254-199089-fin2-metronome.log |
| check:ux-invite-links | exit 0 | PASS | 20261227-152819-199318-fin2-ux-invite-links.log |
| check:one-copy | exit 0 | PASS | 20261227-153253-199523-fin2-one-copy.log |
| Extra: check:time, check:fanout, check:stage | exit 0 | PASS | 20261227-154043-199682-fin2-time.log, 20261227-151836-198870-s6-fanout.log, 20261227-153106-199448-fin2-stage.log |
| Extra: check:links | case 1 red; the base also misses 5 s in 2 of 3 timed runs, but passed a full run | FAIL | 20261227-153354-199614-fin2-links.log, 20261227-135418-196765-base-links.log, 20261227-1506*-dbgl.log to 20261227-1508*-dbgl.log |
| Extra: check:mirror | 3 cases red, all also red at the base | FAIL | 20261227-153742-199648-fin2-mirror.log, 20261227-142959-197625-base-mirror.log |
| Extra: check:song-import | perf 1 passes; perf 2 red | FAIL | 20261227-152934-199378-fin2-song-import.log |
| Extra: check:gig-corners | T2, H1, H4 red: they pin the old title | FAIL | 20261227-150146-198336-s5-gig-corners.log |
