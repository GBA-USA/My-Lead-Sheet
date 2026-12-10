# Ready-to-paste EDGE-CASES rows (share-revoke-phone)

The PATH JAIL lets fix rounds write only the worktree, temp and `cooks\reports`, so they cannot append to `cooks/EDGE-CASES.md`.
`cooks/EDGE-CASES.md` ends at EC-111. Pending row files claim up to EC-121 (EC-120 twice; EC-121 is fix pass 1's row below).
Paste fix pass 1 as EC-121 and fix pass 2 as EC-122, or the next free ids. Grep the pending row files before pasting.

Fix pass 1:

| EC-121 | A background refresh that removes data must not remove what is on screen mid-use. The saved-link prune ran on visibilitychange and `online` on every route, so a friend's stop removed the song page or the Live setlist the player had open when the phone unlocked, and the page fell back to the generic "That song isn't in this library." The brief said "gone at the next open". Known limit: a back-button return to an already-removed id still shows the generic text. | share-revoke-phone self-check fix pass 1 (Dec 10, 2026), judge P2 at 10b325d (probe log 20261210-010511-1622-judge-probe.log); red at 474a621, fixed 100eb76 | check:saved-links "a stop leaves the open song page and Live alone until the next open": open the item, revoke it, fire visibilitychange, require the page to stay; then open the list and require it gone | Gate a background removal by route: run it only while the list screens that own the data are on screen. A detail page, Live or a gig keeps what it shows until the player opens the list. |

Fix pass 2:

| EC-122 | A route gate checked only when an async job starts is no gate. The fix pass 1 prune checked the route before `/api/shares/live`, then wrote whatever the reply said; on a slow network the player had already opened the song, and the write removed it from under them. The pass 1 case replied at once, so it could not see this. | share-revoke-phone fix pass 2 (Dec 10, 2026), CoS P2 at 826e854 (judge probe 20261210-012735-1586-judge-race.log); red at 47b003b, fixed a8bee85 | check:saved-links "a slow live reply after leaving My Songs removes nothing": hold the reply in the page, open the song page, release, require the page and the stored song to stay; unit "a reply after leaving My Songs and Setlists removes nothing" moves the route inside `ask` | Re-read every guard (account, route) after each await, right before the write, from a live source (the address), not a ref the screen sets later. A test of a gated write must hold the reply while the state changes. |
