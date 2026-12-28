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

# PR #311 fix round, 2026-12-27

All four findings from the laptop check at 3e500803 are fixed. `npm run check:gig-mode-sync-fixes` passes with all 35
cases, 11 of them new. Nothing was pushed, so CI has not run on this commit.

## The failing line

- [x] `GUARD runtime: FAIL`: **FIXED** in 66494174. This is finding 1, the script retry with no cap. Case C1 proves it.

## The findings

| Finding | Answer | What changed | Proof |
|---|---|---|---|
| 1. The gig view script was retried every 5 s for ever | FIXED, 66494174 | Six tries, with waits of 5, 10, 20, 40 and 60 s, then none. It starts over when the phone is back online, when the page is shown again, or when the player taps the new "Try again" button on the gig view. | C1: 47 tries in 4 minutes before, 6 after |
| 2. Lineup asks went stale on the leader's sheet | FIXED, 66494174 | `pushRoster` in worker/room.ts is the only place that sends the asks. It runs when the lead, the lineup, the members or the admins change. A phone that may no longer let anyone in gets an empty list, and a reconnecting phone is always answered. | A4 (the asker leaves), A5 (lineup editor), A6 (reconnect), A7 (admin made and removed), A8 (the lead changes hands): red before, green after |
| 3. A member who asked a second time was never shown | FIXED, 66494174 | Each ask line keeps its own state, and that state goes when the ask leaves the server's list. | A3: red before, green after |
| 4. New behaviour had no test | FIXED, d2a0eb57, c0c47db6 and 66494174 | Cases for Not now (A1), a failed Let in (A2), the 2 s and 10 s holds (H1, H2), and the paths above. | A1, A2, H1 and H2 passed on the old code, which did these right. Each fails on a copy with that behaviour broken. |

**So it can't come back:** the asks and the roster go out from one function, and no line outlives its ask. No lint rule
was added. FIX-PROOF.txt names the check.

## What to know before merging

- **Case S2 failed once, then passed.** In the first whole run it took 5662 ms to sync (34 of 35 cases passed). The one rerun, with nothing beside it, took 1280 ms and passed all 35. Another copy of the check overlapped the first run, so load is the likely cause, not a proven one.
- **The hand-off case differs from the reviewer's.** A8 moves the lead from Lee to Ada and back. Ada is an admin; the reviewer's Mo is not. Lee is not an admin either, and Lee loses the ask on giving up the lead and gets it back on taking it again, so the rule is covered for a leader who is not an admin.
- **Not rerun after this fix:** check:gig-check-in, check:gig, check:ux-gig-view, check:one-copy and check:song-import, because the brief limits this session to the build and the named check. Their rows below are from before the fix. worker/room.ts changed, so check:gig-check-in is the one to watch at the merge gate.
- The main script is 272.09 KB gzipped, up from 271.98 KB. The cap is 272.2 KB.
- An ask still waiting is sent again each time someone joins or leaves the gig. The phone draws the same line.
- C1 runs the page's timers of 5 s and over 20 times faster, so the check does not wait out the real minutes.
- The reviewer's P3 nits were left alone.

# gig-mode-sync-fixes: CI fix round, 2026-12-27

CI Deep verify run 52179838806 failed two checks at 81dde6ca. Both pass on this laptop at 14460153, and so do all the
briefed checks. Nothing was pushed, so CI has not run on this commit.

| Failed in CI | Cause | What was done |
|---|---|---|
| check:metronome-start G1 | This branch had made src/App.tsx longer than the base. | The gig title code moved to src/stage-bar.tsx as `useGigTitle`: the key cut, the key and BPM line, and the under-390 px switch that only the title used. App.tsx has 424 lines; the base has 433. What the player sees is unchanged. |
| check:tabs-session-end, "Inspected target navigated or closed" | Not found. It did not happen here. | Run twice, exit 0 both times. No tabs or sign-out file was touched. It could still come back in CI. |

**Rule flips:** none. No check assertion was changed or re-pinned in that round.

The rest of this report is from the retry before that round. The evidence table has the logs of every round.

# gig-mode-sync-fixes: report, 2026-12-27 (corrective retry)

All four fixes are in, and the three checks CI Deep verify failed at 507e3f20 now pass on this laptop. Nothing was pushed
or deployed, so CI has not run on the new commits yet.

## What CI found, and the fix

| Failed in CI | Cause | Fix |
|---|---|---|
| check:gig-end-first-open, "ending twice" | A bug on this branch: every read of a gig carried `asks: []`, which the End reply does not have. | A read names `asks` only while a member is waiting (worker/room-gig.ts). |
| check:gig-corners T2, H1, H4 | The branch put the title on its own line. That broke the Nov 29 ruling: one row beside the buttons, and the count alone below 390 px. | The title is back in its row. The key and BPM have their own line below it (now src/stage-bar.tsx, and src/gig-live.css). The check was not edited. |
| check:gig-mode-sync-fixes S2, B1, L3 | A fault in this check, not the app. S2 saw "Synced" on the page and looked it up in the page's per-frame record before a slow frame had logged it. S2 then stopped with the phone still on Wi-Fi, so B1 and L3 failed after it. | S2 and the join timing wait for the record. S2 always puts the phone back on the server link. |

Each was red first. The two older checks failed here as they did in CI. S2 did not fail here on its own, so the new case S0
draws the record's frames 400 ms apart, and it gave CI's exact error before the fix. L0 and L5 cover the empty `asks`.

The T360 and T390 cases in this cook's own check changed with the layout. They used to want position, key and BPM in the
title. They now want the position in the title and the key and BPM whole on the line below, in the same top bar.

## What changed, all in all

1. **Beat dot.** On the gig stage the dot follows the band's shared click, worked out from band time, for the leader and members. It clears on Stop and on a song change, and never shows with the indicator off. A player with sound on and the dot off still sees the speaker pill, so one tap can bring the dot back.
2. **Late join.** A member not on a live gig's lineup sees "Ask to join tonight's lineup". The leader and the admins get "Let in" and "Not now". Let in adds only that member, and only after they asked. Nobody already playing downloads again. Non-members stay refused.
3. **Top bar, Syncing, song 1.**
   - Under 600 px the key and BPM have a line under the title row. The bar is 80 px tall there. Scrolled down, it folds to one row that still holds all three.
   - Syncing lasts about 1 s. It was 12.1 s at the base with no direct path.
   - A reload shows the band's last song, or no chart until the leader's song arrives. That wait stops after 10 s, so a phone with poor signal still gets a chart.
4. **Status text.** The live gig page says "The gig is live. The leader moves the songs." News from the leader clears "isn't answering" and "dropped" in 0.2 to 0.3 s.

## Why Syncing took so long

The 8 pings were not the slow part. They take about 1 s. The phone opened its server link only after the direct try had failed, 8 s in. Also, the first direct connection a Chrome page makes held it still for about 3 s on this laptop.

Now a server link stands in from the start and feeds only the clock, and the direct try starts once that clock is good (1.5 s at most). A direct link takes over when it opens. The rule of 8 pings is kept.

Sync got stricter. A trace found that 8 pings taken around that freeze gave a clock 245 ms off while the strip said synced. A clock is now served only when its 8 fastest pings agree within 20 ms, or after 24 pings on a route that never settles. Case S3 holds this, and it is red at the base.

## Worth knowing

- **From 390 to 599 px the title row can still end in an ellipsis**, such as "2 of 3 · F…" for a member at 390 px. check:gig-corners wants the full text in that row at 390 px, and it does not fit beside the buttons. The line below has the key and BPM whole.
- A key over 18 characters is cut with an ellipsis, so the BPM keeps its room.
- The main script is 272.09 KB gzipped against a cap of 272.2 KB in check:song-import. The next feature that adds to it will probably go over.
- check:links case 1, check:mirror (3 cases) and check:song-import perf 2 were red on this laptop in the first attempt. All three checks passed in CI at 507e3f20, and the retry changed nothing in the sync code since then (src/links, src/band-time.ts, src/gig-live.tsx, src/gig-live-model.ts, worker/room.ts). They are not among the brief's checks, so they were not run again here.

## Limits

- Everything ran in desktop Chrome. No real phone was used.
- A player let in mid-gig is not added to the live lineup that hand-off reads, so they probably can't be handed the lead that night. Not tested.
- The gigs table has a new nullable column, `asks`. src/data-kinds.ts describes that table to players and does not mention it; the file is outside the brief.
- `src/gig-view-screen.tsx` is new. The brief's first list does not have it, but the CoS fix-round note names it as an owned gig file, so it is authorized. The gig view moved there and loads as its own script, because the main script would go over its size cap: 274.72 KB gzipped with the gig view in it, 271.96 KB as committed, cap 272.2 KB (logs retry/20261227-170426-201029-size-split.log and retry/20261227-170433-201058-size-folded-in.log). The owned src/gig-view.tsx loads it. Every other changed file is on the brief's list or is this cook's paperwork.
- The poteto-mode skill refused to load, since only a person can start it, so the work followed the brief without it.
- package.json has no lint script. `tsc --noEmit` is clean.
- The full `npm run verify` was not run, by the runner's rule. CI is the gate, and CI Deep verify has not run on the new commits, so it is unproven there.

Screenshots are in `screens/`: 360, 390 and 1280 px, day and stage, all taken again after this round's code move (20261227-181617-202266-shots-gig-mode-sync-fixes.log, exit 0, 24 cases).

## EVIDENCE

Logs are in C:/Users/guard/cooks/runs/My-Lead-Sheet_gig-mode-sync-fixes_20261227-175525/tool-logs/ unless a row names an earlier folder:
"first/" is C:/Users/guard/cooks/runs/My-Lead-Sheet_gig-mode-sync-fixes_20261227-125540/tool-logs/ and
"retry/" is C:/Users/guard/cooks/runs/My-Lead-Sheet_gig-mode-sync-fixes_20261227-162142/tool-logs/.
"pr311/" is C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-gig-mode-sync-fixes-fix_20261227-194607/tool-logs/
The "pr311/" rows are this fix round. Every other row is from before it.

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| GUARD runtime, finding 1: the script retry is capped | C1: 47 tries at 3e500803; 6 tries and then none at 66494174 | PASS | pr311/20261227-195209-202807-red-H-C.log, pr311/20261227-201217-203498-whole-alone.log |
| Finding 2: no stale asks | A4 to A8 red on the unfixed code, green after | PASS | pr311/20261227-195209-202805-red-A1-A4.log, pr311/20261227-195209-202806-red-A5-A8.log, pr311/20261227-200234-203219-red-A6.log, pr311/20261227-201217-203498-whole-alone.log |
| Finding 3: a second ask is shown | A3 red on the unfixed code, green after | PASS | pr311/20261227-195209-202805-red-A1-A4.log, pr311/20261227-201217-203498-whole-alone.log |
| Finding 4: the untested paths have cases | A1, A2, H1, H2 fail when the behaviour is broken, green at 66494174 | PASS | pr311/20261227-195615-202972-mut-A1-A2.log, pr311/20261227-195615-202973-mut-H1-H2.log, pr311/20261227-201217-203498-whole-alone.log |
| check:gig-mode-sync-fixes after the fix | 35 of 35 cases on the rerun; S2 failed in the first run | PASS | pr311/20261227-201217-203498-whole-alone.log, pr311/20261227-200832-203412-whole.log |
| npm run build after the fix | exit 0, main script 272.09 KB | PASS | pr311/20261227-200806-203367-build.log |
| Dot follows the shared click | D1 to D4: on during Count in for leader and member, flashing together; off after Stop, after a song change, and with the indicator off. `screens/*-count-in-*` | PASS | 20261227-180205-201643-proof-gig-mode-sync-fixes.log |
| Late member admitted | L0 to L5: asks, leader admits in one tap, enters; an admin admits a second; outsider refused. `screens/late-*`, `leader-lineup-ask-*` | PASS | 20261227-180205-201643-proof-gig-mode-sync-fixes.log |
| Top bar readable | T360, T390, T768, T1024, T1280, leader and member, open and folded. `screens/*-gig-*` | PASS | 20261227-180205-201643-proof-gig-mode-sync-fixes.log |
| Syncing under 3 s | S0 to S3; 12119 ms at the base | PASS | 20261227-180205-201643-proof-gig-mode-sync-fixes.log, first/20261227-132927-195696-base-red.log |
| No song 1 flash | R1 (reload on song 3) and R2 (first open) | PASS | 20261227-180205-201643-proof-gig-mode-sync-fixes.log |
| Live-gig and leader-drop text accurate | G1, G2, B1. `screens/member-live-page-*`, `member-dropped-*` | PASS | 20261227-180205-201643-proof-gig-mode-sync-fixes.log |
| New check red at the base | 17 of the first 21 cases red; B1 and S3 red when run alone | PASS | first/20261227-132927-195696-base-red.log, first/20261227-133204-195779-base-b1.log, first/20261227-153256-199556-base-s3.log |
| CI failures reproduced before the fix | S0, L0, L5, H1 and "ending twice" red; T2 and H4 red in the CI log of run 52169979834 | PASS | retry/20261227-162942-200255-red-s0-frames.log, retry/20261227-162504-200048-red-gig-mode-sync-fixes.log, retry/20261227-162717-200109-red-corners-h1.log, retry/20261227-162724-200140-red-end-first-open.log |
| CI fix: check:gig-corners | exit 0, all cases | PASS | 20261227-180559-201793-proof-gig-corners.log |
| CI fix: check:gig-end-first-open | exit 0 | PASS | retry/20261227-165522-200761-proof-gig-end-first-open.log |
| npm run build | exit 0 | PASS | 20261227-181450-202185-proof-build.log |
| check:gig | exit 0 | PASS | 20261227-180958-201918-proof-gig.log |
| check:ux-gig-view | exit 0 | PASS | 20261227-180411-201721-proof-ux-gig-view.log |
| check:gig-check-in | exit 0 | PASS | 20261227-180959-201948-proof-gig-check-in.log |
| check:metronome | exit 0 | PASS | 20261227-181338-202066-proof-metronome.log |
| check:ux-invite-links | exit 0 | PASS | 20261227-181340-202098-proof-ux-invite-links.log |
| check:one-copy | exit 0 | PASS | 20261227-181447-202155-proof-one-copy.log |
| CI fix: check:metronome-start | exit 0, G1 included | PASS | 20261227-175901-201541-proof-metronome-start.log |
| check:tabs-session-end not red here | exit 0, twice | PASS | 20261227-175745-201451-proof-tabs-session-end.log, 20261227-175826-201497-proof-tabs-session-end.log |
| CI Deep verify on this commit | not pushed, so not run | UNPROVEN | none |
