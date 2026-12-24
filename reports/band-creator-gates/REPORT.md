## HANDOFF
GOAL: Only the person who created a band can make its invite, reset its link, or assign a setlist to it; being an admin is not enough. The server refuses everyone else, and the phone stops offering those actions and says why in plain words.
DECIDED: Antigravity Gemini Neon (gemini-4-neon-high), medium (batch bands-redesign-20261222, wave 2). Base origin/mls-int-20261113 (6dfd644b), which has Wave 1 merged (creator flag fields, never-ending new band invites, nav helpers). No table change. "Creator" means `meta.created_by === caller` and the caller is an active member; role does not matter, so a creator demoted to member is still the creator. Every creator test runs behind the existing band test, so a DM room never gains a creator.
- `POST /api/codes` `kind: "band"`: anyone but the creator is refused `403 not-creator` (was `not-admin` for members).
- `POST /api/bands/reset-link`: creator only, `403 not-creator`.
- `POST /api/bands/code` and `POST /api/bands/join`: a link works while its maker is the creator and still active. Q-A (Terry t2206u, locked to Fable's default): a 7-day link an admin made before this cook keeps working until its own end, at most 7 days, while that admin stays an active admin. Do not kill or extend already-sent links. The server recognises such a link by its short life (`expires_at - created_at` under the never-ending length), which only a pre-cook invite can have. Otherwise `410 code-stopped`.
- `POST /api/bands/library/share-setlist`: creator only, `403 not-creator`. This is "assign".
- Unchanged on purpose: `edit-setlist`, `unshare-setlist`, `edit-song`, `unshare-song` stay "only the one who shared it" (`owned` in worker/room-library.ts), so a setlist a member shared before this cook keeps following its owner's edits and its owner can still remove it. `share-song` stays open to members (Q-E).
- Add `requireCreator(userId)` in worker/room.ts beside `requireAdmin`. Sharing rules are untouched: add a "who may assign" test in front of lineage and `checkSend`, comparing ids only, never content.
Words: `not-creator`: "Only the person who created this band can do that." Invite and Show as QR for anyone else: "Only <creator's name> can invite to this band. Ask them for the link." If the creator is no longer in the band: "The person who created this band is no longer in it, so it can't take new invites." Make admin's question: "Make <name> an admin? Admins can remove members and change band settings."
REJECTED: killing admin-made links on ship day (the other Q-A choice); extending already-sent links; refusing to remove or demote the creator, refusing the creator's Leave band, or passing creatorship on (Q-B, not added here); any band page change beyond the invite gating and words.
Ruled out: treating an admin as the creator (Brian, Dec 22: creator means strictly the person who created the band).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: fable-plan.md 5.5, 3, 4, 6, 7, 9.2, 9.3, 12 (Fable planning cook, Dec 22 2026); Terry go t2206s9784 and Q-A default t2206u, Dec 22 2026 8:34 PM ET.
NEEDS TERRY: none.
Decisions locked (planning grill): Q-A default, existing 7-day admin invite links expire naturally; do not kill or extend already-sent links (Terry t2206u, Dec 22 2026); creator = the person who created the band, not any admin (Brian via Carl, Dec 22 2026); server enforces the gates (Fable plan Dec 22 2026).
Context budget: 200K.
Changes: non-creators lose Invite, Show as QR, Reset link and assigning a setlist to a band; they see the new words instead.

## Fix round (2026-12-24, on top of da189ab)

The laptop check at da189ab failed on four findings. This round fixes all four.

- Finding 2 (P2, builder words). A player in bands who created none of them saw "You're not in a band yet. Start or join one in Bands." The builder now gets its band list from one function, `bandPick(bands, offline)` in src/setlist-builder.tsx. It returns a `BandPick` union (`loading | offline | no-band | not-creator | pick`), and `ShareView` takes only `pick`. An empty list can no longer reach the screen without naming why it is empty. New words: "Only a band's creator can share setlists to it." New case 10 in check:band-creator-gates fails at da189ab by name and passes after the fix.
- Finding 1 (P0, re-pins with no log). The Rule flips table below logs every assertion the PR changed. Files outside the brief's named list also get a REPIN-NEEDED line. This round restored the coverage the PR dropped where the rule did not force the drop: two in-tap share cases in check-hold-members, and three rows plus the two-row band search in check-shared-setlists S5.
- Findings 3 and 4 (paperwork). This file and EDGE-CASES-row.md. `proof/repin-coverage.mjs` checks both, plus the restored cases. It fails at da189ab and passes at the fix commit.

## Rule flips

Line numbers are at da189ab unless marked. "(unnamed)" means the file is outside the brief's named re-pin list.

| Check (file:line) | Old expectation | New expectation | Kind | Where now checked |
|---|---|---|---|---|
| check-bands.ts:86 | outsider makes an invite code: `403 not-a-member` | `403 not-creator` (the creator test runs first) | flipped | same line; check-band-creator-gates 1 |
| check-bands.ts:105-118 | member makes a code / resets the link: `403 not-admin` | `403 not-creator`; make-admin and remove stay `not-admin` | flipped | same loop; check-band-creator-gates 1, 3 |
| check-bands.ts:120-126 | each admin shows their own code; Reset stops both (`stopped: 2`); the other admin's code is `code-stopped` | non-creator admin Mike gets `not-creator` for code and reset; Reset stops the one live code (`stopped: 1`) | flipped; forced, because admins cannot mint, so a second live code cannot exist | same; check-band-creator-gates 2, 3 |
| check-bands.ts:152-169 | a code from an admin who was removed no longer joins | creator Terry's code still works when Mike is removed, and answers `code-stopped` once the creator leaves | actor swap, moved to the leave case | same file "a departed creator's link stops"; check-band-creator-gates 4 |
| check-hold-members.ts:32 | "Only a band admin can do that. Ask an admin to send you the link." | `askCreator(name)`: "Only <name> can invite to this band. Ask them for the link." | words | same |
| check-hold-members.ts:278-292 | admin Dana's code works, then `code-stopped` once Dana is demoted | Dana gets `not-creator`; creator Mike's link works after Mike is demoted and stops once Mike leaves | flipped + actor swap | same case; check-band-creator-gates 2, 4 |
| check-hold-members.ts:685-800 | demoted admin: Invite, Copy link and Share link hand out no dead link, the page catches up (`caughtUp`, `qrGone`), "the share sheet opens inside the tap" | a demoted creator keeps a live link on Invite, Copy link and Share link; a non-creator admin on Side Band sees "Only Terry Bass can invite..." and shares nothing, with no QR | flipped. The PR dropped the in-tap share half; this round restored it as "the creator's share sheet still opens in the Invite tap with a live link" and "the creator's Show as QR Share link still opens in the tap and the QR stays". The page catching up after a refused invite is forced out: a demoted creator is never refused, and a non-creator never gets a link | same file; catching up after a refusal is still covered by "a refused Make admin link brings the page up to date" and "a refused hold-menu choice closes the menu" |
| check-removed-member-code.ts:335-352 | after Sam loses admin, Yes on Reset link shows the server's refusal, the ask and Reset link go away, and Ann's link is not stopped | non-creator admin Ann gets `not-creator` for invite and reset; demoted creator Sam's Yes resets, and the old link answers `410 code-stopped` | flipped; the refused-reset screen is forced out, because no one who still sees Reset link is refused | same case; check-band-creator-gates 3 |
| check-band-library.ts:144-151 | member Dana shares "Dana's warmup" (200); admin Terry editing it gets `not-yours` | Dana gets `not-creator`; creator Mike shares "Mike's warmup" in Side Project, and admin Terry still gets `not-yours` | flipped + actor swap | same; check-band-creator-gates 6, 7 |
| check-abuse-hardening.ts:209-212 | member Sam shares setlist names with bidi and zero-width characters | creator Terry does | actor swap | same |
| check-import-setlist.ts:408-423, 818 | Terry creates The Blue Notes, shares Friday and Sunday sets, makes Sam admin, unshares Sunday | Sam creates it, shares both sets, makes Terry admin, unshares Sunday | actor swap | same; the non-creator admin path is checked again by 3 cases the deep fix round added (Terry creates The Night Owls and The Quiet Owls, Sam is their admin) |
| check-share-revoke.ts:150, 620, 662 | Terry creates each band; Dana, a member, shares setlists | Dana, the sharer, creates each band and makes Terry admin, so the admin-side steps keep their actor | actor swap | same |
| check-join-links.ts:247 | "Only a band admin can do that." | "Only Terry Bass can invite to this band. Ask them for the link." | words | same |
| check-member-confirms.ts:30 | "Make <name> an admin? Admins can invite, remove members and end gigs." | "...Admins can remove members and change band settings." | words | same; check-band-creator-gates 9 |
| check-gig-plan-record.ts:274, 350 + scripts/gig-dates.ts:18 | the chat card holds `REHEARSAL_LINE` | the chat card holds `REHEARSAL_CHAT_LINE`, built with `gigDay(date, null)`; `gigDay` gains an optional `now` and adds ", YYYY" for a date in another year | outside brief: a year-boundary fix this rule did not cause (it matches src `gigLine(gig, new Date())`) | same |
| check-band-move.ts:92 (unnamed) | member Mike shares Friday set (200) | Mike gets `not-creator`; creator Terry shares Friday set | flipped + actor swap | same |
| check-hold-setlists.ts:262-280, 588 (unnamed) | Terry creates Porch Band, Sam joins; Terry Set lives in Porch Band | Sam creates Porch Band so Sam can assign there; Terry creates Terry's Band for Terry Set; the Live hash uses Terry's Band | actor swap | same |
| check-setlist-code.ts:280-301 (unnamed) | the builder shares into The Blue Notes (Terry's band) | Sam creates Sam's Band and shares there; a new assert says The Blue Notes is missing from the builder list | actor swap + new assert | same; check-band-creator-gates 9 |
| check-share-follow.ts:1223-1227 (unnamed) | Terry creates Porch Band and Side Band, Sam joins | Sam creates them, Terry joins | actor swap | same |
| check-shared-setlists.ts:467-507 (unnamed) | member Sam shares Sam Set into The Low Tides; the search "low tides" finds `Bay Set\|Sam Set` | Sam creates Uptown Trio and shares Sam Set there; "low tides" finds `Bay Set`, and a new "uptown" search finds `Sam Set` | actor swap; the two-row band search narrowed | restored this round in S5: "low tides" finds `Bay Set\|Cove Set` |
| check-shared-setlists.ts:731 (unnamed) | Bea sees Owl Set, Bay Set, Sam Set | Owl Set, Bay Set | narrowed | restored this round in S5: Terry, the Tides' creator, shares Cove Set, and Bea sees Owl Set, Bay Set, Cove Set |
| check-tab-retire.ts:176-245, 588 (unnamed) | member Mo shares Mo Set into Tab Band; 3 rows, all 3 marked `aria-current` | Mo gets `not-creator` in Tab Band and shares Mo Set in Mo Shared instead (Pat is admin there); still 3 rows (`ALL_ROWS`), 2 marked as Tab Band's | flipped; marked 3 to 2 is forced, because Mo Set cannot be in Tab Band. Mo Set still shows, unmarked | same |
| check-ux-band-page.ts:397-498 (unnamed) | Sam shares into The Low Tides; Mike shares into Sam's Trio; the builder shares Porch set into The Low Tides | both get `not-creator`; Sam shares into Sam's Trio and Mike into Mike's Band (Sam is admin there); the builder lists Sam's Trio and leaves out The Low Tides | flipped + actor swap | same; check-band-creator-gates 9 |
| check-ux-layout-fix.ts:211-328 (unnamed) | Sam shares Sam's set into The Low Tides | Sam gets `not-creator`, then shares into Sam Band 1 | flipped + actor swap | same |

Named but left unedited: check-e2e-walks, check-chordpro-worker, check-gig-songs, check-ux-plan-gig-route. They were green in CI Deep verify run 51497999797 at da189ab with no edit.

The PR re-pinned these instead of stopping as the brief asked. Each was green in CI Deep verify run 51497999797. CoS to confirm:

```
REPIN-NEEDED check:band-move:92 member assigns a setlist; re-pinned to the creator in the PR instead of stopping
REPIN-NEEDED check:hold-setlists:262 Porch Band creator swapped so Sam can assign; re-pinned in the PR
REPIN-NEEDED check:setlist-code:282 builder target swapped to Sam's own band; re-pinned in the PR
REPIN-NEEDED check:share-follow:1225 band creator swapped to Sam; re-pinned in the PR
REPIN-NEEDED check:shared-setlists:467 Sam Set moved to Sam's own band; re-pinned in the PR, row and search coverage restored this round in S5
REPIN-NEEDED check:tab-retire:176 Mo Set moved out of Tab Band, marked rows 3 to 2; re-pinned in the PR
REPIN-NEEDED check:ux-band-page:397 member shares refused, actors moved to their own bands; re-pinned in the PR
REPIN-NEEDED check:ux-layout-fix:211 Sam's set moved to Sam Band 1; re-pinned in the PR
REPIN-NEEDED check:gig-plan-record:274 year-boundary chat line (with scripts/gig-dates.ts), not caused by this rule; fixed in the PR
```

## Bite proofs

| Case | Mutation | Result | Log |
|---|---|---|---|
| 1-9 | base product code (`git checkout 6dfd644 -- worker src`) | exit=1, all 9 FAIL by name | cooks/runs/My-Lead-Sheet_mlsb-ux-band-creator-gates-verify_20261223-224305/tool-logs/20261223-224815-37219-bite-base.log |
| 5 | `isLegacyBandCode => false` | exit=1, "live legacy admin link previews while active admin ({"error":"code-stopped"})" | same folder, 20261223-224915-37247-bite-legacy-false.log |
| 10 | da189ab product code (the old `bands.filter(created)` plus no-band words) | exit=1, FAIL 10 `got "You're not in a band yet. Start or join one in Bands."` | cooks/runs/My-Lead-Sheet_mlsb-ux-band-creator-gates-fix_20261224-000427/tool-logs/20261224-001030-37538-bcg-case10-red-head-3.log, 20261224-001111-37572-bcg-case10-red-head-4.log |

Red on base by name: the base row above. Green 3 runs at the fix (all 10 cases): tool-logs/20261224-001811-37865-bcg-full.log (exit=0), 20261224-002016-39374-bcg-full-2.log and 20261224-002052-39404-bcg-full-3.log (both "check:band-creator-gates: all passed").

## UI proof

Cases 9 and 10 assert no horizontal scroll, tap boxes of 44 px or more, and a contrast spot check at 344, 360, 412 and 884 px, in stage and day. They cover the admin's and the member's band page words and the builder's band list. Case 10 adds the not-creator words in the builder. Screenshots are written only with `BCG_SHOTS=<dir>`. The verifier checked the 360 stage and day shots by eye at da189ab. This round took no new screenshots.

## Questions and nits for CoS

- `NEVER_BAND_MINUTES` (worker/room-members.ts:260) copies the 10-year `NEVER_MINUTES` in worker/codes.ts. Not fixed: worker/codes.ts is outside this PR's files. Exporting it from codes.ts would stop the copy from drifting.
- Q-A premise: a never-ending link that a non-creator admin made between Wave 1 and this cook now answers `code-stopped`. That matters only if Wave 1 reached players.
- Importing a band file (worker/room-export.ts:120-147, `requireAdmin`) still lets a non-creator admin put setlists into a band. The brief defines "assign" as the share-setlist route only, so this round leaves it alone.
- check:band-creator-gates cases 9 and 10 run the brief's widths (344, 360, 412, 884), not REVIEW.md's default 390 or tablet and desktop. The brief's list governs. The words wrap in an `account-note`.
- One refused share tap sends `share-setlist` twice (src/share-sync.ts:345-359). This predates the PR. It is capped and nothing lands.
- Plan gig sits in this wave's scope. The brief REJECTED "any band page change beyond the invite gating and words", but the CoS fix-round note (2026-12-24) ordered the Plan gig fix, so it is done here, not in QUESTIONS.md.

## Deep fix round (2026-12-24, on top of e248225)

Finding (P2, state-machine): in Plan gig, an admin who did not create the band was still offered Mine and Create a new setlist. Their share got `403 not-creator`, and the step said "The band didn't take the share. Try again later."

- Tests first (9acbd3a, scripts/check-import-setlist.ts only). The fetch stub can answer `403 {error:"not-creator"}`. Three new cases put back the non-creator admin path that the actor swap at :408-423 had dropped:
  1. "a non-creator admin's Setlist step offers only the band's setlists, says why, and plans from one". Terry creates The Night Owls, Sam joins, and Terry makes Sam admin.
  2. "a non-creator admin in a band with no setlist: the step says none yet and why, and offers no share" (The Quiet Owls).
  3. "a not-creator refusal of a share says who can share, never Try again later". The 403 is stubbed because the real path is out of reach once Mine is hidden. This case guards the words if a stale list ever reaches the server.
  On e248225's product code the check was red with 34 ok and exactly these 3 FAIL.
- Fix. src/plan-gig.tsx passes `created={band.created === true}` to `GigSetlistPick`. With `created` false, src/gig-setlist-pick.tsx hides Mine and Create and shows "Only a band's creator can share setlists to it." (the builder's `shareNotCreator` words). With no band rows it adds "No setlist in this band yet." in front. A `not-creator` refusal maps to the same words in `share`, beside `SHARE_WORDS`. Plan gig's "Share a setlist first" and Go to Setlists now show only to the creator, because a non-creator has nothing they can share from.
- The words are a local `WORDS` entry, not an import. setlist-builder.tsx is lazy-loaded, and an import would pull it into the main bundle.
- Reruns: the CoS note's set (build, check:import-setlist, check:ux-plan-gig-route, check:band-creator-gates) and the two other checks that open Plan gig's Setlist step with no band setlist (check:gig-date-display, check:tab-retire). Each of those checks plans as the band's creator, so none is a non-creator re-pin and none was edited. Logs for this round are in `cooks/runs/My-Lead-Sheet_mlsb-ux-band-creator-gates-fix-deep_20261224-014813/tool-logs/`.
- Proof time: check:import-setlist took about 5.5 min here (log start 02:10:03, next log 02:15:34), under the runner's 10-minute proof cap.
- Runner proof: `Test-FixProof` lays the fix head's changed `scripts/` and `package.json` over e248225 before it runs `check:import-setlist`. The 3 new cases therefore run on e248225 product code there (red, as at 9acbd3a) and on the fix (green). FIX-PROOF.txt names the bare script `check:import-setlist`, because the runner matches CHECK against package.json script names.
- Where `created` comes from: Plan gig reads the band from the server on each open (src/plan-gig.tsx:111), and the Worker sets `created` from `meta.created_by === userId` (worker/room-members.ts:114, :137), the same field `asCreator` gates on. No phone cache sits between them, so the step and the server always agree.
- Exit codes: q prints its exit line to the console, not into the log. The green import-setlist and build rows cite what the logs show ("passed", "built"), not an exit code.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| only the creator invites | check:band-creator-gates cases 1, 2 | PASS | tool-logs/20261224-001811-37865-bcg-full.log (+ -2, -3) |
| only the creator resets the link | check:band-creator-gates case 3 | PASS | tool-logs/20261224-001811-37865-bcg-full.log |
| old admin links run out on their own (Q-A) | check:band-creator-gates cases 4, 5; bite isLegacyBandCode => false | PASS | tool-logs/20261224-001811-37865-bcg-full.log; verify run 20261223-224915-37247-bite-legacy-false.log |
| only the creator assigns a setlist | check:band-creator-gates case 6 | PASS | tool-logs/20261224-001811-37865-bcg-full.log |
| earlier member shares still owned by the sharer | check:band-creator-gates case 7 | PASS | tool-logs/20261224-001811-37865-bcg-full.log |
| refusals leak no names | check:band-creator-gates case 8 | PASS | tool-logs/20261224-001811-37865-bcg-full.log |
| phone hides the actions and says why | check:band-creator-gates case 9, UI asserts | PASS | tool-logs/20261224-001811-37865-bcg-full.log |
| builder names why a member who created no band has no band to pick | check:band-creator-gates case 10 (red at da189ab) | PASS | tool-logs/20261224-001111-37572-bcg-case10-red-head-4.log (red), 20261224-001811-37865-bcg-full.log (green) |
| coverage the PR narrowed is back | check:hold-members (2 in-tap cases), check:shared-setlists S5 | PASS | tool-logs/20261224-001421-37684-hold-members-fix.log, 20261224-001712-37763-shared-setlists-fix.log |
| build after the fix | npm run build | PASS | tool-logs/20261224-001231-37622-build-fix.log |
| paperwork present (findings 1, 3, 4) | node reports/band-creator-gates/proof/repin-coverage.mjs | PASS | tool-logs/20261224-002424-39538-repin-proof-red-da189ab.log (red at da189ab, exit=1, 37 FAIL), 20261224-002425-39563-repin-proof-green-tree.log (exit=0, 39 ok) |
| nothing else broke at da189ab | CI Deep verify run 51497999797, 194 checks | PASS | GitHub Actions run 51497999797 |
| non-creator admin in Plan gig (deep round) | check:import-setlist, 3 new cases (red at 9acbd3a on e248225 product code) | PASS | deep run tool-logs/20261224-015117-42476-import-setlist-before.log (red, exit=1, 34 ok, 3 FAIL; the file run then differed from 9acbd3a by one doc-comment line only), 20261224-021003-43097-import-setlist.log (green at 3564cc9, 37 ok, "check:import-setlist passed") |
| build after the deep fix | npm run build (tsc --noEmit + vite) | PASS | deep run tool-logs/20261224-020759-42983-build.log ("built in 7.45s") |
| Plan gig route unchanged (deep round) | check:ux-plan-gig-route | PASS | deep run tool-logs/20261224-020829-43013-ux-plan-gig-route.log |
| server gates unchanged (deep round) | check:band-creator-gates | PASS | deep run tool-logs/20261224-020927-43053-band-creator-gates.log (exit=0, 10 ok) |
| creator's empty-band Plan gig keeps Share a setlist first and Go to Setlists | check:gig-date-display, check:tab-retire | PASS | deep run tool-logs/20261224-021534-43147-gig-date-display.log (16 ok, passed), 20261224-022517-43488-tab-retire.log (exit=0, 12 of 12 ok; this check prints no "passed" line, and the earlier 021610 run's exit was not seen) |
| nothing else broke at the fix commit | full check set | UNPROVEN | runs once at the merge gate (fix rounds skip the full suite) |
