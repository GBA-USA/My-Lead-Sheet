# Ready-to-paste EDGE-CASES row (eff-codes-flake)

The PATH JAIL lets a fix round write only its worktree, temp and `cooks\reports`, so this round cannot append to
`cooks/EDGE-CASES.md`. Paste the row below after EC-76 (the last row on Dec 7, 2026). If EC-77 is taken by then,
use the next free id.

| EC-77 | A check taps a control that the app shows only after an async reply (Send and Send to a friend… after /api/me, Public after /api/chat/dm) after a fixed pause (`settle()`, a fixed 250 ms). On a slow runner the reply lands after the pause and the tap finds nothing. Wait on the app's own signal for that control, never a fixed pause. | eff-codes-flake corrective retry for Deep verify 47919876474 at ec3da67 (Dec 7): check:new-song went red twice on different cases (case 6 "a Send to a friend… button to tap", case 5 "a Public button to tap"). Test first c315979, fix 2aa2f39, self-check fix pass 1 (P2 CLASS=paperwork). | check:new-song cases 5 and 6 run with the slow-reply stance (`SLOW_API` answers /api/me 1.5 s and /api/chat/dm 1 s late) and `page.until` the Send button and the enabled Public choice. Both fail at ec3da67's waits; putting either old pause back fails cases 5 and 6 (proof/mutate-new-song.mjs, 2 of 2). | Any cook that edits scripts/check-new-song.ts (`openSignedInSong`, `SLOW_API`, cases 5 and 6) or `settle` in scripts/app-page.ts, or adds a check that taps a control gated on /api/me, /api/chat/dm or another server reply. |

Pasted by CoS on Dec 7, 2026, 5:40 PM ET as EC-77 (line 83) in cooks/EDGE-CASES.md after EC-76 (PR 186 verify paperwork finding).
