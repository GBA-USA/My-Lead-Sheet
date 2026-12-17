# signin-guest-week: questions for Terry

## Q1. What should a guest's pass link say once the invite and the accepted pass end at different times?

**Where it shows:** the page a pass link (`/c/guest.…`) lands on when the link itself has ended. Today the code is made with the pass and lives exactly as long as the pass (`worker/room-guest.ts` `guests/create` stores the code with the pass's end, and the end is signed into the code text, so it can't be moved later).

**What changed:** the link now ends when the **invite** closes (the end of the gig's date on the latest clock). An accepted pass now runs **7 days from accepting**, so the two ends are no longer the same:

- **Accepted on gig day, link tapped again on day 3:** the link has ended, so the page says "This pass has ended", but the pass still works in the app for 4 more days. In the app itself (gig card, charts, chat) everything is right; only the link's own page is wrong.
- **Invite made 10 days early, accepted on day 1, link tapped on day 9:** the pass ended on day 8, but the link still lands in the app (no "ended" page). The app then opens the pass sheet, which says "This pass has ended." from the Worker. So the guest is told, one screen later.

check:guest "after expires_at the charts are hidden and deleted on the next open with the network off" asserts the second case's link page itself says "This pass has ended" (`scripts/check-guest.ts:666`, base aa92c0e :636). It is red for this reason and is **not** re-pinned (REPIN-NEEDED in REPORT.md).

**Options:**
1. Keep it as built. The app always says the right thing; only the link's landing page can be early or late. Re-pin the one assert to "the app says the pass has ended" instead of the landing page.
2. Make the link last as long as the longest pass it can make (invite close + 7 days), so it never says "ended" while a pass is live. The landing page would then always hand over to the app, which says "This pass has ended" when it has. Same re-pin as option 1.
3. Have the landing page ask the band's room about the pass. More work, in `worker/codes.ts` (not owned by this cook).

Recommendation: option 2. It is a one-line change in `worker/room-guest.ts` (the code's end), and the guest never sees "ended" for a pass that still works.

## Resolution (Dec 17, 2026, 8:23 AM ET)

Terry picked **option 2** (card t2019s9138): "Make the link last invite close + 7 days so it never says ended while a pass is live, let the app say when it has ended, and update the two checks."

Applied by CoS on branch cook/signin-guest-week (off 04066fe):
- worker/room-guest.ts, POST /api/bands/guests/create: the code (link) now ends at the invite's close + 7 days of GUEST_DAY_MS. An accepted pass still runs a flat 7 days from accepting, and the app says "This pass has ended" once it has.
- scripts/check-guest.ts:666 re-pinned as option 2 says: after the pass ends, the link still hands over to the app (302), and the app then says "This pass has ended".
- scripts/check-guest-identity.ts:734-739 "sweep after end": setup only, now on a second Worker with a short GUEST_DAY_MS. Every assert is unchanged.
- Two more asserts pinned the old rule "the code ends with the invite" and went red from option 2 itself, so they were updated to the new link end (invite close + 7 days): scripts/check-guest.ts:237 and scripts/check-guest-week.ts:262.
