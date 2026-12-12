# REPORT: band-setlists-tab-retire (PR #218), deep fix round

Goal: Bands loses its Setlists tab, band setlists live under Setlists > Shared with me, and every old way in opens that
screen. This round fixes verify finding A: a valid band setlist link must never read as gone before this account's band
sync has answered. It also commits this paperwork (finding B).

## HANDOFF

- Worktree C:\Users\guard\cooks\wt-fix-deep-pr218, detached. Failed head 8e21ad4.
- Commits: 23e5f8a (check case only), daaf535 (product fix), then the commit that adds this REPORT and FIX-PROOF.txt.
- Nothing pushed, merged or deployed. Tree clean after the last commit.
- The original cook REPORT (round 1, with its own Rule flips table) is on the GBA box. It is not reconstructed here.
  The fix round 1 REPORT and FIX-PROOF were untracked in C:\Users\guard\cooks\wt-fix-pr218, which no longer exists.
  The verify cook recovered their text from that run's stream.jsonl. The Rule flips table below is built from the pin
  list (C:\Users\guard\cooks\briefs\band-setlists-tab-retire.checks.md) and the verify findings, not from those REPORTs.
- Open for CoS: the nits below. Nothing blocks.

## Finding A: what was wrong and the fix

Root cause. `useSharedSetlists` (src/library-lists.tsx) set `ready` once the phone read for the account settled. That
read is what the phone held before the band sync. `SharedSetlists` (src/shared-setlists.ts) judged the mark with
`ready ? goneWords(mark, rows) : null`. So a band joined, a setlist shared since the last sync, or a fresh phone read as
"That setlist isn't shared with you any more." until the sync wrote the rows. With no signal it stayed that way. A
second window: the sync resolves before the generation-triggered phone re-read lands, so a bare "synced" flag would
still have judged against pre-sync rows. A third: the sync effect ran only on `[userId, syncTick]`, so a link set into
the hash while Setlists stayed open was judged by an older sync. Leg 3 of the check proves this one only since round 4
(see the end of this report): before it, Setlists had not answered its own sync when the leg began, so nothing was judged.

Data shape (daaf535):
- `read: { userId, generation, rows }`, where `generation` is the phone generation the read ran for.
- `answered: { userId, markKey, generation } | null`. Set when a sync begun for this account and this mark answers,
  with `phoneGeneration()` at that moment. A refusal counts as an answer. No signal (`unreachable`) does not.
- `judged` = the read is this account's, the answer is for this account and this mark, and
  `read.generation >= answered.generation`. The phone bumps the generation only after a write has landed
  (src/phone-db.ts), so a read at that generation holds what the sync wrote.
- `SharedSetlists` shows the gone words only when `judged`. `ready` and `data-ready` are unchanged.
- The mark key is in the sync effect's deps. A new link syncs again. The sync replaces each band's rows, so this adds no
  duplicate.

## Runs (Windows, quiet runner; logs in this run folder's tool-logs)

| Label | Commit | Exit | Result |
|---|---|---|---|
| tab-retire-head | 23e5f8a (new case, 8e21ad4 product code) | `q: [tab-retire-head] exit=1` | FAIL only on "a slow first sync never reads as gone" (no gone words while the sync is held); 8 ok |
| tsc | fix in tree | `q: [tsc] exit=0` | `tsc --noEmit -p .` |
| tab-retire-fix-wip | fix in tree, before commit | `q: [tab-retire-fix-wip] exit=0` | 9 ok |
| shared-setlists | fix in tree, same bytes as daaf535 | `q: [shared-setlists] exit=0` | check:shared-setlists passed |
| setlist-code | daaf535 | `q: [setlist-code] exit=0` | check:setlist-code passed |
| join-links | daaf535 | `q: [join-links] exit=0` | check:join-links passed |
| tab-retire-fix | daaf535 | `q: [tab-retire-fix] exit=0` | 9 ok, no FAIL (20261211-180713-1776-tab-retire-fix.log) |

Why these checks: check:tab-retire is the only check that asserts the gone words (grep of scripts/ for
`shared-setlists-gone`, "isn't shared with you", "No setlists from that band"). check:shared-setlists owns the hook's
sync, offline and account-switch cases (S3, S4, S5, S9, S12). check:setlist-code and check:join-links open marked links,
which now sync again on a new mark. Not run: `npm run verify` and the full suite (the brief leaves them to the merge
gate).

## Rule flips (all rounds)

Round 1 is the cook's tab removal. Round 2 is fix round 1 (8e21ad4). Round 3 is this round. Group letters are the pin
list's MAY-RE-PIN groups.

| Round | Group | Site | Flip | Approval |
|---|---|---|---|---|
| 1 | A | band-library:213, setlist-code:242, e2e-walks:45, bands:232, ux-band-page:51, ux-theme-sweep:590 | Five band tabs become four (Songs, Chat, Gigs, Members) | Pin list |
| 1 | B | chordpro-phone:1459-1461, gig-plan-record:429-432, list-rows:454-460, phone-layout:237-239, ux-gig-view:460-461, ux-plan-gig-route:241-251 | `#/band/<id>?s=setlists` opens Setlists > Shared with me | Pin list |
| 1 | C | band-library, setlist-code, e2e-walks, gig-plan, join-links, ux-band-page, ux-collapse-everywhere, ux-layout-fix, ux-plan-gig-route, ux-invite-links, import-setlist (sites as listed in the pin list) | The band Setlists tab walk goes to Shared with me | Pin list |
| 1 | D | band-library:291, ux-band-page:462, e2e-walks:146, :393, setlist-code:255-263 | "+ Share a setlist" / "+ New setlist" use the Setlists screen buttons | Pin list |
| 1 | E | gig-plan:227, :253, gig-plan-record:432, import-setlist:811, ux-plan-gig-route:140 | Plan a gig goes through Gigs > Plan a gig > Setlist step | Pin list |
| 1 | F | band-library:326-329; ux-layout-fix :294, :304, :318; ux-band-page:375, :394, :403; phone-layout case 1 :242-257 | Band-view extras Shared with me does not carry flip to absent; case names and counts kept | Pin list |
| 2 | F | check-ux-plan-gig-route:261, :273 | Download, Download all and the offline Wi-Fi line are absent on the band setlist view (BandOpen passes no gig). The pack's offline words stay covered by check-import-setlist.ts:1309 | REPIN-NEEDED, CoS approved Dec 11 2026 5:55 PM ET, now in pin group F |
| 2 | F | check-ux-collapse-everywhere:295 | The band Setlists stop is pinned (`route.likeMySetlists ? top > TALL : top > TALL !== route.folds`), replacing a skip | REPIN-NEEDED, CoS approved Dec 11 2026 5:55 PM ET, now in pin group F |
| 3 | none | none | No flip. This round adds one case to check-tab-retire and changes no existing assert | n/a |

## EDGE-CASES

| Edge case | Where | Covered by |
|---|---|---|
| A valid band setlist link (setlist form, band-only form, or set into the hash while Setlists is open) opened before this account's band sync answers, or with no signal: no gone words until the sync answers; with no signal, only the No signal note, and the row comes back marked when the signal returns | src/library-lists.tsx useSharedSetlists, src/shared-setlists.ts SharedSetlists | check-tab-retire "a slow first sync never reads as gone": legs 1-2 (held first sync, both link forms); leg 3 (Setlists synced, proven by gone words for `set_gone`, then the sync held before Late Two is shared and its link set into the hash: the gone words leave, Late Two is absent, none show; red with the markKey resync removed); leg 4 (Off Band and Off Set made with the sync already failing: Off Set absent, the No signal note is the only note) |

No EDGE-CASES.md file exists in this repo, so the row lives here.

## Disagreements with CLAUDE.md or the plan

None found for this round.

## Nits (P3, not fixed)

- src/shared-setlists.ts:231. A hung save that did land on the server comes back on Try again as `changed`. The player
  reads "Someone in the band changed it first" for their own save, and must retype their newer edit. Unexercised: the
  check's hang never reaches the server.
- Plan gig's "Share a setlist first. / Go to Setlists" for a band with no setlists lands on "No setlists from that band
  are shared with you. Back to Bands", which points the admin away from where they would share one.
- "Nothing shared with you yet" still shows on a phone with no rows before the first sync answers. Same root cause as
  finding A. Not gated on `judged` because check-shared-setlists.ts:685,693 waits for `.shared-setlists-empty`, and
  changing that is outside this finding.
- The signed-out case closes the sign-in sheet but never completes a sign-in to see the rows marked.
- App.tsx passes `onSignIn` while signed in too. Harmless.
- Earlier nits stand: chordpro-phone IndexedDB reset, gig-plan-record dead Friday branch, `latest()` catch,
  `setlistsHref` encoding, and the PRE-EXISTING Shared with me sync with no read limit (library-lists.tsx, the sync in
  useSharedSetlists). With finding A fixed, a sync that never answers now shows no gone words rather than wrong ones.

## Round 4: check-only fix (2026-12-11, focused re-check of 3c082d8)

Goal: legs 3 and 4 of "a slow first sync never reads as gone" fail when the markKey resync is removed. No src/ change,
no layout change, no other case or check file touched.

Exact failing item:
- P2 CLASS=stale-ui scripts/check-tab-retire.ts:387-406, legs 3 and 4 cannot fail. FIXED in 7b7a141, proven by
  check:tab-retire. With the markKey mutant (src/library-lists.tsx:359 deps and :362 judged) the check is red on leg 3:
  `q: [tab-retire-mutant-red] exit=1`, "FAIL a slow first sync never reads as gone: timed out waiting for the gone words
  leave for a link opened on Setlists while the sync is held". Restored with git checkout:
  `q: [tab-retire-restored] exit=0`, 9 ok; `q: [build] exit=0`. Logs and file names in FIX-PROOF.txt.
- REPORT.md:25-26, :78 and FIX-PROOF.txt:15-18 overclaimed. FIXED in this paperwork commit: the third-window line, the
  EDGE-CASES "Covered by" cell and FIX-PROOF legs 3 and 4 now say what each leg proves.

Deviation from the handoff's DECIDED leg 3. Holding before the share alone kept the mutant green (measured,
`q: [tab-retire-mutant] exit=0`, 9 ok). A React-state probe showed why. When leg 3 began, `answered` was null on the
real code and on the mutant alike: Setlists, mounted in leg 2, had not yet answered its own sync. So `judged` was false
whatever the markKey, and the leg never reached the path under test. Leg 3 now first opens
`#/setlists?band=<late>&setlist=set_gone` and waits for the gone words, the one on-screen proof that this screen's sync
has answered. After that it holds the sync, shares Late Two and sets its link. The asserts the handoff asked for are all
in: Late Two absent, no gone words while held, Late Two marked on release. One more assert was added, that the gone words
leave on the new link, and that is where the mutant goes red. Leg 4 follows the handoff as written. Leg 4 cannot catch
the markKey mutant, because My Songs unmounts Setlists and the fresh mount syncs anyway. It now proves the no-signal
path: Off Set absent, the No signal note the only note.

Make it impossible: CHECK level. The precondition the leg depends on ("Setlists already synced") is now asserted on
screen rather than assumed, and the mutant run proves the leg can fail. Structure or types would mean a src/ change,
which this round rules out.

Runs this round: check:tab-retire (mutant, then restored) and npm run build only. No other check was run. No other red
check, so there is no REPIN-NEEDED.
