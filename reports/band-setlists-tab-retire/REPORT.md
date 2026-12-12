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

## Evidence (CoS paperwork, 2026-12-12, from verify 20261212-001154 at 3c63f18)

| Objective | One proof | Result |
|---|---|---|
| tab gone, old links | check:tab-retire "four band tabs", "old links open Setlists marked", "gone setlist link has a way back", "sharer keeps Edit on a legacy row only" | PASS. Verify hands-on run at 3c63f18: `q: [tab-retire] exit=0`, 9 ok, no FAIL (C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-band-setlists-tab-retire-verify_20261212-001154\tool-logs\20261212-001638-1853-tab-retire.log). Legs 3 and 4 of "a slow first sync never reads as gone" go red with the markKey mutant (Round 4 above). |
| re-pins in list only | Rule flips table vs briefs\band-setlists-tab-retire.checks.md | PASS. Per-line table below: every changed hunk in the 18 edited check files, base aa362cf vs 3c63f18. The verify matched every removed line to a MAY-RE-PIN site A-F (group F includes the two sites CoS approved Dec 11 2026 5:55 PM ET) or to the brief's Changes line. Case names and counts kept. |
| related checks | RUN-LOCAL list exit 0 (check:tab-retire, check:routes, check:mirror, check:setlist-builder, check:import-setlist, check:setlist-code, check:band-library, check:bands, check:e2e-walks, check:ux-band-page, check:ux-plan-gig-route, check:ux-theme-sweep, check:shared-setlists, check:chordpro-phone, check:gig-plan-record, check:list-rows, check:phone-layout, check:ux-gig-view, check:gig-plan, check:join-links, check:ux-collapse-everywhere, check:ux-layout-fix, check:ux-invite-links, check:headless-driver, check:metronome-start) | PASS. GitHub Deep verify run 48933045422 at 3c63f18 completed with every job green (guard, reuse, build, shards 1-7, report; 146 checks), which covers the whole RUN-LOCAL list. A local run of the list is not recorded in this paperwork; CI is the proof. |

## Rule flips per line (CoS paperwork, 2026-12-12)

Every changed hunk in the 18 edited check files (scripts/check-tab-retire.ts is new and not listed). "Base" is the line at
merge base aa362cf (mls-int after PR 219); "Head" is the line at 3c63f18. The pin list numbers lines at 8f233d3, so a site
whose line moved is matched to its nearest pin-list site; "case at" means the hunk sits in the case of that site (a
helper the re-pins call, or a later assert in the same walk). Before and after show the first changed line of the hunk.

Named row the pin list asks for (band-library legacy-setlist edit case):

| Check | Base | Head | Group (pin site) | Before | After |
|---|---|---|---|---|---|
| band-library | :306 | :335-337 | C (:306-:332 edit case) | edit-setlist on the followed row `bandSet.setlistId` | shares a legacy row first through /api/bands/library/share-setlist with `localId: null` ("Porch Worship"), then runs :306-:332's edit and refusal against that row from Shared with me; same case name and count |

All hunks:

| Check | Base | Head | Group (pin site) | Before | After |
|---|---|---|---|---|---|
| band-library | after :184 | :185-204 | A (case at :213) | (none; added) | // The band's setlists live under Setlists > Shared with me (cook band-setlists-tab-retire); Mine's builder... (+16 more) |
| band-library | :213 | :233 | A (:213) | assert.deepEqual(await app.texts(".band-tabs [role=tab]"), ["Songs", "Setlists", "Chat", "Gigs", "Members"]... | assert.deepEqual(await app.texts(".band-tabs [role=tab]"), ["Songs", "Chat", "Gigs", "Members"], "the band ... |
| band-library | :257 | :277 | C (:257) | await tab("Setlists"); | await tab("Gigs"); |
| band-library | :290-296 | :310-325 | C (:290) | await tab("Setlists"); (+6 more) | await site.evaluate(`location.hash = "#/setlists"`); (+15 more) |
| band-library | :306 | :335-337 | C (:306) | const latest = await mike.call("/api/bands/library/edit-setlist", { bandId, setlistId: bandSet.setlistId, b... | // A legacy band setlist (no setlist of Sam's behind it), which only its sharer edits, from Shared with me. (+2 more) |
| band-library | after :307 | :339-340 | C (:306) | (none; added) | await site.evaluate(`location.hash = ${JSON.stringify(`#/band/${bandId}?s=members`)}`); (+1 more) |
| band-library | :311-320 | :344-354 | C (:311) | await tab("Setlists"); (+9 more) | await openShared("Porch Worship"); (+10 more) |
| band-library | :322-324 | :356-358 | F (:326) | await app.click("Save"); (+2 more) | await app.click("Save", `document.querySelector(".shared-setlist-open")`); (+2 more) |
| band-library | :326-329 | :360-362 | F (:326) | await app.click("Church", `document.querySelector(".band-library-chips")`); (+3 more) | // The band Setlists tab's filters went with the tab (pin list F): no Church tag chip, no Shared by me chip. (+2 more) |
| band-library | after :333 | :367-368 | C (:332) | (none; added) | await site.evaluate(`location.hash = ${JSON.stringify(`#/band/${bandId}?s=members`)}`); (+1 more) |
| bands | :232 | :232 | A (:232) | assert.deepEqual(await app.texts(".band-page .band-tabs [role=tab]"), ["Songs", "Setlists", "Chat", "Gigs",... | assert.deepEqual(await app.texts(".band-page .band-tabs [role=tab]"), ["Songs", "Chat", "Gigs", "Members"],... |
| chordpro-phone | :1460-1461 | :1460-1464 | B (:1461) | await ui.until(`document.querySelector(".band-library-setlists")?.textContent.includes("P14 Mixed Set")`, "... (+1 more) | // The old link opens Setlists > Shared with me (cook band-setlists-tab-retire); the set's songs are in its... (+4 more) |
| chordpro-phone | after :1462 | :1466-1468 | B (:1461) | (none; added) | // Shared with me saved the set in a version 3 phone store, which the band tab never made; P18 opens versio... (+2 more) |
| e2e-walks | :45 | :45 | A (:45) | const BAND_TABS = ["Songs", "Setlists", "Chat", "Gigs", "Members"]; | const BAND_TABS = ["Songs", "Chat", "Gigs", "Members"]; |
| e2e-walks | :134-135 | :134-135 | C (:135) | * Which band sections are on screen, each by what only it shows: Songs its "Band songs stay here." note, Se... (+1 more) | * Which band sections are on screen, each by what only it shows: Songs its "Band songs stay here." note, Ch... (+1 more) |
| e2e-walks | :146 | removed (after :145) | D (:146) | Setlists: worded("button", "+ Share a setlist"), | (none; removed) |
| e2e-walks | :379 | :378 | C (case at :391) | assert.deepEqual(await shownTexts(".band-page .band-tabs [role=tab]"), BAND_TABS, "the sections are Songs, ... | assert.deepEqual(await shownTexts(".band-page .band-tabs [role=tab]"), BAND_TABS, "the sections are Songs, ... |
| e2e-walks | :391-401 | :390-412 | C (:391) | await visit("Setlists"); (+10 more) | // The band's setlists live under Setlists > Shared with me; Mine's builder shares one (cook band-setlists-... (+22 more) |
| e2e-walks | :466-467 | :477-481 | C (:466) | await visit("Setlists"); (+1 more) | await p.route.go(`#/band/${bandId}?s=setlists`); (+4 more) |
| gig-plan-record | :429 | :429-430 | B (:429) | await site.evaluate(`location.hash = ${js(`#/band/${bandId}?s=setlists`)}`); | // A band setlist row has no Plan a gig now (pin list E): Gigs > Plan a gig > the Setlist step > Friday set. (+1 more) |
| gig-plan-record | :431-432 | :432-435 | B (:432) | await app.until(`[...(${page(bandId)}?.querySelectorAll(".band-library-setlists li") ?? [])].some((li) => l... (+1 more) | await app.click("Plan a gig", page(bandId)); (+3 more) |
| gig-plan | after :130 | :131-139 | C (case at :225) | (none; added) | /** A band setlist row has no Plan a gig now (pin list E): Gigs > Plan a gig > the Setlist step > that setl... (+7 more) |
| gig-plan | :225-227 | :234 | C (:225) | await tab("Setlists"); (+2 more) | await planFromStep("Friday set"); |
| gig-plan | :252-253 | :259 | C (:252) | await tab("Setlists"); (+1 more) | await planFromStep("Friday set"); |
| import-setlist | after :308 | :309-316 | C (case at :545) | (none; added) | /** The band's setlists, under Setlists > Shared with me since the band tab went (cook band-setlists-tab-re... (+6 more) |
| import-setlist | :544-545 | :552-553 | C (:545) | // The second screen: the band's Setlists tab shows the shared setlist with no reload. (+1 more) | // The second screen: Setlists > Shared with me shows the shared setlist with no reload. (+1 more) |
| import-setlist | :547-548 | :555-556 | C (:547) | `[...(${page(blue.bandId)}?.querySelectorAll(".band-library-setlists .band-library-name") ?? [])].some((el)... (+1 more) | `[...${sharedRows(blue.bandId)}].some((row) => row.dataset.name === "Porch set")`, (+1 more) |
| import-setlist | :802-812 | :810-812 | C (:803) | await openBand(blue.bandId); (+8 more) | // Shared with me has no Plan a gig: Gigs > Plan a gig > the Setlist step > Sunday set (pin list E). (+2 more) |
| import-setlist | after :1180 | :1181-1193 | C (:1180) | (none; added) | if (name === "Setlists") { (+11 more) |
| import-setlist | after :1243 | :1257-1266 | C (:1243) | (none; added) | if (name === "Setlists") { (+8 more) |
| join-links | :304-306 | :304-306 | C (:305) | await openBand(lowTides); (+2 more) | // The band's setlists are under Setlists > Shared with me (cook band-setlists-tab-retire); Show code is in... (+2 more) |
| join-links | after :307 | :308-309 | C (:306) | (none; added) | await site.evaluate(`${harbor}.click()`); (+1 more) |
| join-links | :309-310 | :311-312 | C (:306) | await app.click("Show code", harbor); (+1 more) | await app.click("Show code", `document.querySelector(".shared-setlist-open")`); (+1 more) |
| join-links | :374 | :376 | C (:374) | await waitFor(`!!document.querySelector(${js(`.band-library-setlists [data-setlist="${setlistId}"][aria-cur... | await waitFor(`!!document.querySelector(${js(`.shared-setlist-row[data-key="${lowTides}/${setlistId}"][aria... |
| join-links | :444-446 | :446-454 | C (:444) | const row = (id: string) => `document.querySelector(${js(`.band-library-setlists [data-setlist="${id}"]`)})`; (+2 more) | // Each row opens its read-only view in Setlists > Shared with me, where Show code is (cook band-setlists-t... (+7 more) |
| join-links | :448-449 | :456-461 | C (:446) | assert.ok(!(await site.evaluate<string[]>(`[...${row(emptyId)}.querySelectorAll("button")].map((b) => b.tex... (+1 more) | await openRow(emptyId); (+5 more) |
| join-links | :453-454 | :465-466 | C (:446) | await app.click("Show code", row(setlistId)); (+1 more) | await app.click("Show code", view); (+1 more) |
| join-links | :456-457 | :468-469 | C (case at :446) | const line = [...document.querySelectorAll(".band-page p")].find((p) => p.textContent.trim() === ${js(membe... (+1 more) | const line = [...document.querySelectorAll(".shared-setlist-open p")].find((p) => p.textContent.trim() === ... (+1 more) |
| join-links | :486-491 | :498-511 | C (:487) | await openBand(lowTides); (+5 more) | await site.evaluate(`location.hash = "#/songs"`); (+13 more) |
| list-rows | after :454 | :455 | B (:454) | (none; added) | // The old link opens Setlists > Shared with me (cook band-setlists-tab-retire), where Bay Set opens read-o... |
| list-rows | :456 | :457 | B (:454) | `[...document.querySelectorAll(".band-library-setlists .band-library-name")].some((el) => el.textContent.tr... | `!!document.querySelector(".shared-setlists[data-ready=true] .shared-setlist-row[data-name='Bay Set']")`, |
| list-rows | :460-461 | :461-462 | B (:460) | await s.evaluate(`[...document.querySelectorAll(".band-library-setlists .band-library-row")].find((b) => b.... (+1 more) | await s.evaluate(`document.querySelector(".shared-setlist-row[data-name='Bay Set']").click()`); (+1 more) |
| list-rows | :463 | :464 | B (:460) | // Lineup phone downloads the gig pack automatically (or tap Download if still shown), so Downloaded ✓ sh... | // Shared with me's view carries Show code and Live only (pin list F): no Downloaded ✓; the songs this ph... |
| list-rows | :465-466 | :466-467 | B (:460) | `[...document.querySelectorAll(".band-setlist-songs li")].slice(0, 2).every((li) => li.textContent.includes... (+1 more) | `[...document.querySelectorAll(".band-setlist-songs li")].slice(0, 2).every((li) => !!li.querySelector(".so... (+1 more) |
| list-rows | :482 | :483 | B (case at :460) | assert.ok(rows[0].text.includes("Downloaded ✓"), `row 0 Downloaded ✓ (${js(rows[0].text)})`); | assert.ok(!rows[0].text.includes("Downloaded ✓"), `row 0 has no Downloaded ✓ in Shared with me (${js(ro... |
| list-rows | :488 | :489 | B (case at :460) | assert.ok(rows[1].text.includes("Downloaded ✓"), `row 1 Downloaded ✓ (${js(rows[1].text)})`); | assert.ok(!rows[1].text.includes("Downloaded ✓"), `row 1 has no Downloaded ✓ in Shared with me (${js(ro... |
| phone-layout | :237 | :237-238 | B (:237) | const ROW = `${page}.querySelector(${js(`.band-library-setlists li[data-setlist="${setlistId}"]`)})`; | // The band's setlists are under Setlists > Shared with me (cook band-setlists-tab-retire): ROW is that row... (+1 more) |
| phone-layout | :239 | :240 | B (:239) | await go(`#/band/${bandId}?s=setlists`, `!!${page} && !!${ROW}`, "the band's Setlists"); | await go(`#/band/${bandId}?s=setlists`, `!!${ROW}`, "the band's Setlists"); |
| phone-layout | :247 | :248 | F (:242) | const row = await site.evaluate<{ name: Box; lines: number; actions: Record<string, boolean> }>(`(() => { | const measured = await site.evaluate<{ name: Box; lines: number }>(`(() => { |
| phone-layout | :249-251 | :250 | F (:257) | const actions = {}; (+2 more) | return { name: __look.box(li.querySelector(".shared-setlist-row")), lines: __look.lines(li.querySelector(".... |
| phone-layout | after :253 | :253-267 | F (:257) | (none; added) | // Show code and Edit are in the row's opened view; Plan a gig is not in Shared with me (pin list F). (+13 more) |
| phone-layout | :256 | :270 | F (:257) | assert.deepEqual(row.actions, { "Show code": true, "Plan a gig": true, Edit: true }, "each action is on scr... | assert.deepEqual(row.actions, { "Show code": true, "Plan a gig": false, Edit: true }, "Show code and Edit a... |
| phone-layout | :338 | :352 | F (case at :257) | const row = await site.evaluate<{ w: number; lines: number }>(`(() => { const li = ${ROW}; return { w: li.q... | const row = await site.evaluate<{ w: number; lines: number }>(`(() => { const li = ${ROW}; return { w: li.q... |
| setlist-code | :150 | :150-152 | C (:150) | const setlistRow = (setlistId: string) => `document.querySelector(${js(`.band-library-setlists [data-setlis... | // A band setlist's row is in Setlists > Shared with me (cook band-setlists-tab-retire); Show code is in it... (+2 more) |
| setlist-code | after :204 | :207-226 | D (case at :239) | (none; added) | const openSetlistsScreen = async () => { (+15 more) |
| setlist-code | :242 | :264 | A (:242) | assert.deepEqual(await app.texts(".band-tabs [role=tab]"), ["Songs", "Setlists", "Chat", "Gigs", "Members"]... | assert.deepEqual(await app.texts(".band-tabs [role=tab]"), ["Songs", "Chat", "Gigs", "Members"], "the band ... |
| setlist-code | :253 | :275 | C (:253) | await bandTab("Setlists"); | await openSetlistsScreen(); |
| setlist-code | :255-259 | :277-284 | D (:255) | await app.click("+ New setlist", `document.querySelector(".band-page")`); (+3 more) | await site.evaluate(`document.querySelector(".setlists-new-btn").click()`); (+7 more) |
| setlist-code | :261-264 | :286-299 | C (:264) | await app.click("Save", `document.querySelector(".band-page")`); (+3 more) | await builderTap("Add"); (+13 more) |
| setlist-code | :279-280 | :314 | C (:280) | await openBandFromTab(); (+1 more) | await openSetlistsScreen(); |
| setlist-code | :282-283 | :316-320 | C (:280) | assert.ok(!(await buttonsIn(setlistRow(pEmpty))).includes("Show code"), "an empty setlist has no Show code"); (+1 more) | await openSharedRow(pEmpty); (+4 more) |
| setlist-code | :285-286 | :322-323 | C (:290) | await app.click("Show code", setlistRow(pFriday)); (+1 more) | await app.click("Show code", openView); (+1 more) |
| setlist-code | :289-290 | :326 | C (:290) | await bandsView("band"); (+1 more) | await openSetlistsScreen(); |
| setlist-code | :292 | :328-329 | C (:290) | await app.click("Show code", setlistRow(pFriday)); | await openSharedRow(pFriday); (+1 more) |
| setlist-code | :294 | :331 | C (:290) | assert.equal(await sheetText(".band-page .codes-words"), "Friday set ┬╖ The Blue Notes", "the QR says which... | assert.equal(await sheetText(".shared-setlist-open .codes-words"), "Friday set ┬╖ The Blue Notes", "the QR ... |
| setlist-code | :301 | :338 | C (:301) | await app.until(`document.querySelector(${js(`.band-library-setlists [data-setlist="${pFriday}"][aria-curre... | await app.until(`document.querySelector(${js(`.shared-setlist-row[data-key="${pBand}/${pFriday}"][aria-curr... |
| setlist-code | :391-392 | :428 | C (:392) | await openBandFromTab(); (+1 more) | await openSetlistsScreen(); |
| setlist-code | :394-395 | :430-435 | C (:392) | assert.ok(!(await buttonsIn(setlistRow(pQuiet))).includes("Show code"), "Sam's view of Terry's Private band... (+1 more) | await openSharedRow(pQuiet); (+5 more) |
| ux-band-page | :51 | :51 | A (:51) | const SECTIONS = ["Songs", "Setlists", "Chat", "Gigs", "Members"]; | const SECTIONS = ["Songs", "Chat", "Gigs", "Members"]; |
| ux-band-page | after :119 | :120-134 | A (case at :51) | (none; added) | // A band's setlists are under Setlists > Shared with me (cook band-setlists-tab-retire). (+12 more) |
| ux-band-page | :366-370 | :381-382 | C (:367) | await openBand(lowTides.bandId, "The Low Tides"); (+4 more) | await openShared(lowTides.bandId, "Friday set"); (+1 more) |
| ux-band-page | :375 | :387-388 | F (:375) | await app.until(`[...${view}.querySelectorAll("ol li")].every((li) => li.textContent.includes("Downloaded Γ... | await app.until(`${view}.querySelectorAll("ol li").length === 3`, "the songs in Shared with me"); (+1 more) |
| ux-band-page | :379-380 | :392 | F (:375) | await app.click("Back", view); (+1 more) | await closeShared(); |
| ux-band-page | :384-387 | :396 | C (:385) | await openBand(lowTides.bandId, "The Low Tides"); (+3 more) | await openShared(lowTides.bandId, "Sam's set"); |
| ux-band-page | :389-394 | :398-400 | C (:390) | await openBand(trio, "Sam's Trio"); (+5 more) | await openShared(trio, "Trio set"); (+2 more) |
| ux-band-page | :398-407 | :404-408 | C (:399) | await openBand(trio, "Sam's Trio"); (+9 more) | await openShared(trio, "Mike's trio set"); (+4 more) |
| ux-band-page | :412-415 | :413 | C (:413) | await openBand(lowTides.bandId, "The Low Tides"); (+3 more) | await openShared(lowTides.bandId, "Friday set"); |
| ux-band-page | :420 | :418 | C (:413) | await app.click("Live", `${page(lowTides.bandId)}.querySelector(".band-setlist-view")`); | await app.click("Live", sharedView); |
| ux-band-page | after :459 | :458-485 | C (:461) | (none; added) | // Mine reads the library the app loaded, where the band's old picker read storage: load the page again to ... (+25 more) |
| ux-band-page | :461-470 | removed (after :486) | C (:461) | await section(lowTides.bandId, "Setlists"); (+9 more) | (none; removed) |
| ux-band-page | :526 | :542 | C (:526) | for (const name of ["Setlists", "Gigs", "Members"]) { | for (const name of ["Gigs", "Members"]) { |
| ux-collapse-everywhere | :220 | :220 | C (:220) | Setlists: `${page}.querySelectorAll(".band-library-setlists li").length >= 7`, | Setlists: `document.querySelectorAll(".shared-setlists[data-ready=true] .shared-setlist-row").length >= 7`, |
| ux-collapse-everywhere | after :224 | :225 | C (:220) | (none; added) | if (name === "Setlists") return bandSetlists(); |
| ux-collapse-everywhere | after :244 | :246-251 | C (:246) | (none; added) | // The band's setlists are under Setlists > Shared with me (cook band-setlists-tab-retire); the old link la... (+4 more) |
| ux-collapse-everywhere | :246-248 | :253-256 | C (:246) | await section("Setlists"); (+2 more) | await bandSetlists(); (+3 more) |
| ux-collapse-everywhere | :269 | :277 | C (case at :247) | const ROUTES: { what: string; open: () => Promise<void>; folds: boolean }[] = [ | const ROUTES: { what: string; open: () => Promise<void>; folds: boolean; likeMySetlists?: boolean }[] = [ |
| ux-collapse-everywhere | :272 | :280-282 | F (case at :295) | ...Object.keys(SECTION_READY).map((name) => ({ what: `band page ${name}`, open: () => section(name), folds:... | // The band's Setlists stop is now Setlists > Shared with me, the My setlists page, which folds with a smal... (+2 more) |
| ux-collapse-everywhere | :285 | :295-300 | F (case at :295) | if (top > TALL !== route.folds) wrong.push(`${route.what}: its top is ${Math.round(top)} px, so it ${top > ... | if (route.likeMySetlists ? top > TALL : top > TALL !== route.folds) (+4 more) |
| ux-collapse-everywhere | :347 | :362 | C (:347) | { what: "band page Setlists", open: () => section("Setlists") }, | { what: "band page Setlists", open: bandSetlists }, |
| ux-gig-view | :460 | :460-461 | B (:460) | const setlists = `${bandPage(bandId)}?.querySelectorAll(".band-library-setlists .band-library-row")`; | // The old link opens Setlists > Shared with me (cook band-setlists-tab-retire). (+1 more) |
| ux-gig-view | :463 | :464 | B (:461) | await app.until(`!!${bandPage(bandId)}?.querySelector(".band-setlist-view")`, "the band setlist view", 15000); | await app.until(`!!document.querySelector(".shared-setlist-open .band-setlist-view")`, "the band setlist vi... |
| ux-invite-links | :349 | :349-350 | C (:349) | await waitFor(`!!document.querySelector(${js(`.band-library-setlists [data-setlist="${setlistId}"][aria-cur... | // A band setlist code opens Setlists > Shared with me with its row marked (cook band-setlists-tab-retire). (+1 more) |
| ux-layout-fix | after :218 | :219-225 | C (:225) | (none; added) | // The band's setlists are under Setlists > Shared with me (cook band-setlists-tab-retire); the old link la... (+5 more) |
| ux-layout-fix | :225 | :232 | C (:225) | Setlists: `${page}.querySelectorAll(".band-library-setlists li").length >= 10`, | Setlists: `document.querySelectorAll(".shared-setlists[data-ready=true] .shared-setlist-row").length >= 10`, |
| ux-layout-fix | :230 | :237 | C (:230) | const setlistRows = () => app.texts(`.band-page .band-library-setlists .band-library-name`); | const setlistRows = () => app.texts(`.shared-setlists .shared-setlist-row .song-title`); |
| ux-layout-fix | :300 | :307 | C (:297) | assert.ok(labels.includes("Shared by me"), `a Shared by me pill (${js(labels)})`); | assert.ok(!labels.includes("Shared by me"), `no Shared by me pill: the band's filters went with the tab (${... |
| ux-layout-fix | :310-315 | :317-319 | C (:307) | await app.click("Shared by me", `document.querySelector(".band-page .band-library-chips")`); (+5 more) | assert.equal(await site.evaluate<string \| null>(`${PILL}?.getAttribute("aria-pressed") ?? null`), null, "n... (+2 more) |
| ux-layout-fix | :324-334 | :328-329 | C (:322) | const pill = await site.evaluate<{ box: Box; lines: number; page: number; shown: boolean } \| null>(`(() => { (+10 more) | const pill = await site.evaluate<{ pill: boolean; page: number }>(`({ pill: !!${PILL}, page: document.docum... (+1 more) |
| ux-layout-fix | :498-500 | :493-495 | C (:498) | await site.evaluate(`[...${page}.querySelectorAll(".band-library-setlists .band-library-row")].find((b) => ... (+2 more) | await site.evaluate(`document.querySelector('.shared-setlist-row[data-name="Friday set"]').click()`); (+2 more) |
| ux-plan-gig-route | :17 | :17 | C (:17) | * says "Share a setlist first." and its "Go to Setlists" button lands on `#/band/<bandId>?s=setlists`. Send... | * says "Share a setlist first." and its "Go to Setlists" button lands on `#/setlists?band=<bandId>`. Send t... |
| ux-plan-gig-route | :20-22 | :20-22 | C (:17) | * A band setlist's read-only view `.band-setlist-view` shows, when a gig is planned from it, each song with (+2 more) | * A band setlist's read-only view, now in Setlists > Shared with me (cook band-setlists-tab-retire), offers... (+2 more) |
| ux-plan-gig-route | after :117 | :118 | C (:120) | (none; added) | // A band setlist opens from Setlists > Shared with me (cook band-setlists-tab-retire), read-only: Show cod... |
| ux-plan-gig-route | :119-123 | :120-126 | C (:120) | await openBand(bandId); (+4 more) | await site.evaluate(`location.hash = "#/songs"`); (+6 more) |
| ux-plan-gig-route | :125 | :128 | C (:122) | const setlistView = (bandId: string) => `${page(bandId, "setlist")}?.querySelector(".band-setlist-view")`; | const setlistView = (_bandId: string) => `document.querySelector(".shared-setlist-open .band-setlist-view")`; |
| ux-plan-gig-route | after :135 | :139 | C (:138) | (none; added) | /** Gigs > Plan a gig > the Setlist step > that band setlist (a band setlist row has no Plan a gig now, pin... |
| ux-plan-gig-route | :138-140 | :142-143 | C (:138) | await section(bandId, "Setlists"); (+2 more) | await section(bandId, "Gigs"); (+1 more) |
| ux-plan-gig-route | after :141 | :145-148 | C (:140) | (none; added) | const step = `[...(${plan(bandId)}?.querySelectorAll('.gig-setlist-pick [data-group="band"] li button') ?? ... (+3 more) |
| ux-plan-gig-route | :249-251 | :256-258 | B (:251) | await onPage(empty); (+2 more) | await app.until(`location.hash.startsWith("#/setlists") && !!document.querySelector(".setlists-actions")`, ... (+2 more) |
| ux-plan-gig-route | :254 | :261 | B (:251) | await check("Download all fetches the pack once and every row shows Downloaded ✓", async () => { | await check("a band setlist in Shared with me offers no Download or Download all and asks for no pack", asy... |
| ux-plan-gig-route | :257 | :264-265 | F (:261) | assert.ok((await rows(blue.bandId)).every((row) => row.includes("Download") && !row.includes("Downloaded Γ£... | // Shared with me's view carries Show code and Live only: Download, Download all and Downloaded ✓ went wi... (+1 more) |
| ux-plan-gig-route | :259-260 | :267 | F (:261) | await app.click("Download all", setlistView(blue.bandId)); (+1 more) | assert.ok(!(await buttonsIn(setlistView(blue.bandId))).includes("Download all"), "no Download all in Shared... |
| ux-plan-gig-route | :262 | :269 | F (:261) | assert.equal((await calls()).pack - before, 1, "one pack request for the whole setlist"); | assert.equal((await calls()).pack - before, 0, "opening it asks for no pack"); |
| ux-plan-gig-route | :266 | :273 | F (:261) | await check("offline Download shows the Wi-Fi line and no row flips", async () => { | await check("offline, a band setlist in Shared with me offers no Download, shows no Wi-Fi line and no row f... |
| ux-plan-gig-route | :268 | :275 | F (:273) | await app.until(`[...(${setlistView(blue.bandId)}?.querySelectorAll("ol li button") ?? [])].filter((b) => b... | await app.until(`[...(${setlistView(blue.bandId)}?.querySelectorAll("ol li") ?? [])].length === ${LATE.leng... |
| ux-plan-gig-route | :271-272 | :278-279 | F (:273) | await site.evaluate(`[...${setlistView(blue.bandId)}.querySelectorAll("ol li button")].find((b) => b.textCo... (+1 more) | assert.equal(await site.evaluate<number>(`[...${setlistView(blue.bandId)}.querySelectorAll("ol li button")]... (+1 more) |
| ux-plan-gig-route | :275 | :282 | F (:273) | assert.ok(after.length === LATE.length && after.every((row) => row.includes("Download") && !row.includes("D... | assert.ok(after.length === LATE.length && after.every((row) => !row.includes("Download")), `no row flips to... |
| ux-plan-gig-route | :308-310 | :315-317 | C (:308) | await section(tides.bandId, "Setlists"); (+2 more) | await site.evaluate(`location.hash = ${js(`#/band/${tides.bandId}?s=setlists`)}`); (+2 more) |
| ux-theme-sweep | :590 | :590-592 | A (:590) | ...["Songs", "Setlists", "Chat", "Gigs", "Members"].map(sectionStop), | // Four band tabs; the band's setlists open under Setlists > Shared with me by the old link (cook band-setl... (+2 more) |

## Round 5: the sharer's Save shows the saved name; check:tab-retire stops racing (2026-12-12, from verify of 2e92cd7)

Source: state\verify-band-setlists-tab-retire-pr218-findings.md, P2 stale-ui and P2 paperwork.

What was wrong. After the sharer's good Save, BandOpen dropped the edit-setlist reply and showed the phone's pre-save
`row` until `latest()` (a second /api/bands/library read) wrote the phone. If that read was slow, the view showed the
old title. If it failed, `.catch(() => {})` left the title, the row and the rev stale until the next Setlists sync,
and the next Edit sent the old rev, so it was refused as "changed". check:tab-retire read the title once with no wait
at :292, so it raced that window.

Fix (src/shared-setlists.ts, BandOpen only):
- `save()` keeps the reply in `fresh` and the view, editor and loading words show `setlist`: `fresh` while its rev is
  newer than the phone row's, else the row. So the saved name and rev are on screen in the same render that closes
  the editor, and the next Edit sends the saved rev.
- Before `latest()`, `onPhone()` writes the reply into this band's rows on the phone (`holdSharedSetlists`, which
  wakes the Shared with me reader). It never puts back an older rev than the phone has, and it writes only on a
  phone that already holds this account's band data (`heldFor`), so a late save never claims a phone another account
  has since taken. A failed phone write still runs `latest()`.
- No change to src/App.tsx or any other src file.

Check (scripts/check-tab-retire.ts):
- :292 now waits for the title with `app.until`, the same expected value and words, with the 15000 ms cap :244 uses.
- New case "a good Save keeps its name when the follow-up read fails". Every /api/bands/library read on the page fails as
  no signal, starting before Setlists opens. The sharer saves Legacy Kept, and the follow-up read is seen to fail. Then:
  the view shows and keeps Legacy Kept, the server holds it (read as Mo, off the page), and the Shared with me row shows
  it. The next Edit opens Legacy Kept, and its save (Legacy Kept Two) is not refused.
- Earlier cases untouched. ASSERT-DIFF.txt: one line removed (the :292 one-shot read, replaced by the wait), no
  assert, expected value or cap removed.

Paperwork: EDGE-CASES-row.md holds the deep fix round's row (copied byte for byte from §EDGE-CASES :79) and this
round's row.

Not chased (P3): a band sync begun before the save can still land after it and write the older rows back to the phone.
The view keeps the saved name (`fresh` has the newer rev), but the list row can show the old name until the next sync.
That write happens in src/library-lists.tsx saveSharedSetlists, outside save() and outside this brief's files. It was
there before this round.

The poteto-mode skill named at the top of the brief could not be loaded: the Skill tool refuses it (it is marked for
user invocation only), so this round followed the brief directly.

Probe files: round5/make-probe.mjs builds the probe (a copy of the check whose `window.__hang = false` line also delays
POST /api/bands/library by 1.5 s); round5/*.log are the probe runs. The probe file itself was deleted after use.

### Evidence (round 5, Windows, quiet runner)

| Objective | Proof | Result |
|---|---|---|
| red before, green after | Probe at 2e92cd7 (HEAD check and src): `q: [probe-before] exit=1`, "FAIL no answer keeps the edits with Try again: the view shows the name the editor held" (round5/probe-before.log). Same probe on the fix: `q: [probe-after] exit=0`, 10 ok (round5/probe-after.log). HEAD's old one-shot check on the fixed src: `q: [probe-oldcheck-newsrc] exit=0` (round5/probe-oldcheck-newsrc.log), so the name is on screen at once | PASS |
| flake gone | `npm run check:tab-retire` 8 times one after another: `q: [tab-retire-x8-1..8] exit=0` each, 8 of 8, 10 ok every run (round5/tab-retire-x8-*.log) | PASS |
| new case can fail | save() reverted (`git checkout HEAD~1 -- src/shared-setlists.ts`): `q: [revert-save] exit=1`, "FAIL a good Save keeps its name when the follow-up read fails: timed out waiting for the saved name in the view"; restored with `git checkout HEAD -- src/shared-setlists.ts`, tree clean | PASS |
| nothing weakened | ASSERT-DIFF.txt: 1 line removed (the :292 read, now an app.until with the same value and words); no assert, expected value or cap removed | PASS |
| neighbours | `q: [shared-setlists] exit=0` (round5/shared-setlists.log); `q: [import-setlist] exit=0` (round5/import-setlist.log). Also `q: [build] exit=0` (round5/build.log). No lint script in package.json | PASS |

## Round 6: onPhone mutants killed; a late save never claims a switched phone (2026-12-12, self-check of 9b59ff1)

Goal: the three onPhone mutants that check:tab-retire let through now each fail a case, and a save that answers after
an account switch leaves the new account's Shared with me alone. Source: VERIFY.md in this worktree (three P2s, P3 nits).

What was wrong.
- Finding 1 (data-shape, :245) and finding 3 (state-machine, :244): the code was right, but no case would fail if it
  broke. "a good Save keeps its name..." never looked at the band's other rows, and no case put a newer rev on the
  phone before the save's answer arrived.
- Finding 2 (state-machine, :241): no case switched account while a save was in flight. Writing that case showed a
  real bug at 9b59ff1, the P3 nit on latest() (:233-234). Pat's save answers after Pat signs out and Lee signs up and
  joins Tab Band. onPhone's guard stops its own write, but `latest()` then reads Tab Band as Lee, succeeds, and calls
  `holdSharedSetlists(Pat, ...)`. Its `claimPhone(Pat)` clears the phone, so Lee's Shared with me goes empty.
  onPhone's guard also ran before an await, which left the same window open (P3 nit).

Fix (src/shared-setlists.ts, BandOpen only). A single `hold(setlists)` writes this band's rows only while
`heldFor(userId)`. It checks right before `holdSharedSetlists`, whose `claimPhone` compares the owner in the same tick.
Both `latest()` and `onPhone()` write through it. onPhone's early `if (!heldFor(userId)) return` is gone: on a phone
that is not this account's, `sharedSetlistsOnPhone` returns [] and `hold` writes nothing. No Worker, SQL or other src
change.

Check (scripts/check-tab-retire.ts, 12 cases):
- "a good Save keeps its name when the follow-up read fails": after back(), Mo Set and Porch Set are still rows (finding 1).
- New "a Save answered late keeps the newer rev on the phone" (finding 3). Pat saves Legacy Slow. The save lands but
  the page holds its answer, and Pat taps Cancel. Another phone of Pat's saves Legacy Newer, and an `online` sync brings
  it into the view. Then every band library read fails and the answer is released. The view and row keep Legacy
  Newer, the next Edit opens Legacy Newer, and its save (Legacy Last) is not refused.
- New "a Save answered after an account switch leaves the new account's rows" (finding 2, plus the latest() nit).
  Pat saves Legacy Switch with the answer held. Pat signs out. Lee Late signs up on this phone with the app's own
  sign-up, joins Tab Band and opens Setlists. Then the answer is released. The case waits for the follow-up read to
  answer, so it cannot pass because the read timed out first. Lee's Legacy Switch, Mo Set and Porch Set rows stay.
  The answer was held 2761 ms at head, under the 15000 ms read limit.
- "signed out is not trapped": its sign-out steps moved unchanged into a `signOut()` helper the new case shares. No
  assert, expected value or cap was removed or loosened.

Red on head (9b59ff1 src, the new check; logs in round6/):
- `q: [tab-retire-head] exit=1`. "FAIL a Save answered after an account switch leaves the new account's rows: Lee's
  row Legacy Switch stays ([])". The other 11 are ok (round6/tab-retire-head.log).
- Finding 1 mutant `[kept]`: `q: [tab-retire-head-mutant-siblings] exit=1`. "FAIL a good Save keeps its name when the
  follow-up read fails: the band's other row Mo Set stays (["Late Set","Late Two","Later Set","Off Set","Legacy Kept"])".
  The two later save cases cascade, since the second save never ran (round6/tab-retire-head-mutant-siblings.log).
- Finding 3 mutant `const kept = done;`: `q: [tab-retire-head-mutant-norev] exit=1`. "FAIL a Save answered late keeps
  the newer rev on the phone: the view keeps the newer rev" (round6/tab-retire-head-mutant-norev.log).
- Each mutant was put in with sed and removed with `git checkout -- src/shared-setlists.ts`, and the tree was clean
  before the fix.

Green after, the finding 2 mutant on the fix, and the neighbours: see "Evidence (round 6)" below, filled in after the
proof runs.

Not chased (P3, unchanged, for CoS): the saveSharedSetlists race in src/library-lists.tsx (outside BandOpen and outside
this brief's files), and the edit-setlist reply that has no shownSongIds survivor mapping (worker/room-library.ts:343
vs :261, a Worker reply shape, inferred, not run).

The Skill tool loaded poteto-mode this round. Principles that shaped it:
- Test Behavior, Not Implementation: every new assert reads rows, titles or the editor, never IndexedDB or the owner key.
- Fix Root Causes: the account-switch case found the guard missing on latest(), so the fix guards the one write both paths use.
- Subtract Before You Add: onPhone's own guard was deleted, not kept as a second copy.

### Evidence (round 6, Windows, quiet runner, code at fea570b; logs in round6/)

| Objective | Proof | Result |
|---|---|---|
| P2-1 case can fail | `[kept]` mutant at 9b59ff1: `q: [tab-retire-head-mutant-siblings] exit=1`, "the band's other row Mo Set stays" (tab-retire-head-mutant-siblings.log) | PASS |
| P2-3 case can fail | `const kept = done;` at 9b59ff1: `q: [tab-retire-head-mutant-norev] exit=1`, "the view keeps the newer rev" (tab-retire-head-mutant-norev.log) | PASS |
| P2-2 red before | `q: [tab-retire-head] exit=1` at 9b59ff1 src, "Lee's row Legacy Switch stays ([])", 11 ok (tab-retire-head.log) | PASS |
| green after | `q: [tab-retire-fix] exit=0`, 12 ok; rerun `q: [tab-retire-fix-2] exit=0`, 12 ok. Answer held 2739 and 2731 ms, under the 15000 ms read limit (tab-retire-fix.log, tab-retire-fix-2.log) | PASS |
| P2-2 case can fail on the fix | guard removed from hold(): `q: [tab-retire-fix-mutant-noheld] exit=1`; onPhone alone writing unguarded: `q: [tab-retire-fix-mutant-onphone-unguarded] exit=1`. Both "Lee's row Legacy Switch stays ([])". Restored with `git checkout -- src/shared-setlists.ts` each time (tab-retire-fix-mutant-*.log) | PASS |
| nothing weakened | `git diff 9b59ff1 fea570b -- scripts/check-tab-retire.ts` removes one line, the `check("signed out is not trapped"` opener, which comes back below the new cases. Its sign-out steps now sit word for word in `signOut()`. No assert, expected value or cap removed | PASS |
| neighbours | `q: [shared-setlists] exit=0`, 0 FAIL (shared-setlists.log); `q: [build] exit=0` (build.log); `npx tsc --noEmit` exit=0 (tsc.log) | PASS |

Not run, per the runner rule: the full `npm run verify`. CI Deep verify on Linux is the gate. VERIFY.md (the runner's
findings file, changed in the worktree) is left uncommitted.

## Round 7: pin "the saved name shows at once" (check only)

Finding (verify of 4e5a110, P2 stale-ui): the `fresh` override in src/shared-setlists.ts:213-215 shows the save's reply
until the phone's row catches up with its rev. No case pinned it. With `fresh` off, the view showed the old title for a
moment after Save and check:tab-retire stayed green.

Check only (scripts/check-tab-retire.ts, "a good Save keeps its name when the follow-up read fails"). Just before Save,
`window.__titles = []` and a MutationObserver on document.body (subtree, childList, characterData) records the trimmed
text of `.shared-setlist-open .band-setlist-view h3` on every change. After the "the saved name in the view" wait, the
observer is disconnected and the case asserts the titles never include "Legacy Later": "the old name never shows after
Save". 11 lines added, none removed. No src change, and no other case or check file was edited.

The Skill tool refused poteto-mode this round (disable-model-invocation: only the user can start it), so it was not
loaded. The brief was followed as written.

### Evidence (round 7, Windows, quiet runner, src at 4e5a110; logs in round7/)

| Objective | Proof | Result |
|---|---|---|
| new assert can fail | Mutant line 215 `const setlist = fresh && false ? fresh : row.setlist;`: `q: [tab-retire-mutant-nofresh] exit=1`, "FAIL a good Save keeps its name when the follow-up read fails: the old name never shows after Save (["Legacy Later","Legacy Kept"])". The two later save cases cascade because the second save never ran. Restored with `git checkout -- src`, and `git status --short` then showed only ` M scripts/check-tab-retire.ts` (tab-retire-mutant-nofresh.log) | PASS |
| green at head | Five runs in a row: `q: [tab-retire-head-1..5] exit=0`, each 12 ok, 0 FAIL (tab-retire-head-1.log ... tab-retire-head-5.log) | PASS |
| nothing weakened | `git diff scripts/check-tab-retire.ts` adds 11 lines and removes 0 (ASSERT-DIFF.txt) | PASS |
| neighbour | `q: [shared-setlists] exit=0`, 14 ok, 0 FAIL (shared-setlists.log); `q: [build] exit=0` (build.log). No lint script in package.json | PASS |

Not run, per the runner rule: the full `npm run verify`. CI Deep verify on Linux is the gate.
