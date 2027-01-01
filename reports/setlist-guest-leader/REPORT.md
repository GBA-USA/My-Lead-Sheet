# Setlist code guests, the leader's side

## HANDOFF
- GOAL: In Live, whoever may end the set sees its guests, removes one and resets the setlist code, and the code sheet says guests can follow along.
- DECIDED: branch cook/setlist-guest-leader off origin/mls-int-20261113 at 9b41010d, after PR #375. The brief asked for a Sonnet writer. This run was on claude-opus-5-6. Calls POST /api/bands/gig/guests, /api/bands/gig/guests/remove and /api/bands/setlist-code/reset. The server decides who may.
- REJECTED: band invite or Invite sheet changes; guest joins over the Live socket; toasts over the lead sheet.
- DONE MEANS: check:live-guests L1 to L6 green 3 runs in a row, named checks green, this report opens with the HANDOFF and ends with the evidence table.
- SOURCE: guest-pass-20261231-PLAN.md sections 2, 4 and 7, with its ADDENDUM, which wins.
- NEEDS TERRY: none.
- Ruled out: worker/ edits, src/links/, src/gig-live.tsx, src/gig-live-model.ts, src/App.tsx, new packages, deploys, fixed sleeps, weakened checks, any guest cap or set-full screen, approval, per-setlist guest switches.
- Context budget: 200K
- Decisions locked: a scan is enough; 6 hours at most; no guest cap; guests follow the leader's key; the leader can remove guests; old printed codes admit guests; Reset stops new joins only.
- Changes: the ••• menu gains a Guests row; the code sheet's note changes and it gains Reset code; package.json adds check:live-guests.

## What changes for people
- The leader, the backup and band admins see "Guests · 12" in the ••• menu. It opens a list with each guest's name, whether they are connected, and Remove.
- The open list finds new guests by itself every 10 seconds.
- Remove asks nothing, then says "Removed. To keep them out, reset the code."
- Reset code asks once. It is in the Guests sheet and under the setlist's code. Guests already in stay.
- The code sheet now says "Bandmates open this setlist. Anyone else can follow along while you play it Live."
- With no signal the sheet says the list may be old and offers Retry.

## How it is built
- `src/live-guests.tsx` (new) has the row, the sheet and the list.
- `ResetCode` is in `src/setlist-code.tsx`. Both sheets use it.
- The leader and the admin the gig names get the row at once. Anyone else gets it only after the server answers their list request. A plain follower's menu sends one request, is refused, and shows nothing.
- The code sheet shows Reset code to an admin, or to someone the live set's guest list answers.
- A list asked for before a Remove is dropped, so it cannot bring the guest back.
- `src/band-setlist-view.tsx` was on the owned list and needed no change.

## Worth knowing
- A backup who opens ••• with no signal gets no Guests row until the server has answered once. `check:stage` pins the backup's menu with no server to Close alone.
- An admin who is not on the lineup and is not the gig's named admin has no ••• in Live. That was so before. They can reset from the code sheet.
- Escape and ✕ close the Guests sheet and the ••• menu together.

## Rule flips
- `scripts/check-join-links.ts:456`, the one string the brief names. Old: "Only members of The Low Tides can open this code." New: "Bandmates open this setlist. Anyone else can follow along while you play it Live." The assertion is as exact as before.

RESULTS_GO_HERE
