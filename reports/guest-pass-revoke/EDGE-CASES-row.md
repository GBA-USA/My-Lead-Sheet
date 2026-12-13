# EDGE-CASES rows (pending paste, guest-pass-revoke, Dec 13 2026)

## Landed: EC-163

EC-163 is already in cooks/EDGE-CASES.md (line 121). Kept here as the record of what this PR added first.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|----|-----------|--------------|----------------------|----------------------------------------|
| EC-163 | A revoke that only refreshes the list leaves the made-pass QR and link on screen, so the admin can still show or copy a dead pass. Revoke had no ask, and the end line showed weekday and time only, so a pass ending today and one ending in 7 days read the same. Fix: Revoke opens "Revoke this pass?" (Yes, revoke / Cancel) and sends nothing until Yes. Success closes the QR panel only when it shows the revoked pass (a different pass from the list leaves it open). A failed revoke (offline) keeps the pass live, keeps its QR, shows the offline line and returns the Revoke button. The end line carries month and day. | src/guest-pass.tsx (guest-pass-revoke, VET2 D10/D11/D12, Dec 13 2026) | check:guest-pass-revoke "end line date" pure and in app (today, tomorrow, +7 days), "qr closes" (with the 360 to 1280 px day/stage sweep and the 44 px Yes, revoke / Cancel tap target), "revoking a different pass from the list keeps the on-screen QR panel open", "cancel keeps" (zero revoke requests), "offline revoke failure keeps the pass live" | A screen that revokes, deletes or ends something while a view of it (QR, link, share code) is still mounted, or a destructive button with no ask |

## New: EC-169 (deep fix round, stalled revoke)

Next free id when written: EC-169. EDGE-CASES.md tops out at EC-168, and no pending row file claims more (`reports/guest-pass-revoke/proof/paperwork.mjs` computes it). If EC-169 is taken by paste time, use the next free id.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|----|-----------|--------------|----------------------|----------------------------------------|
| EC-169 | A write whose busy flag disables its buttons until `api()` settles locks them for good when the server never answers. `api()` has no time limit, and an offline test (`Network.setBlockedURLs`) rejects at once, so only a reply that never comes shows it. Revoke's Yes, revoke and Cancel stayed disabled with no error line until a reload. Fix: send through `within(api(...), SEND_TIMEOUT_MS)` (the src/plan-gig.tsx:145 pattern), so after 15 s the ask closes, Revoke comes back and the offline line shows. | src/guest-pass.tsx `revoke` (PR #241 verify at 669c567, G2 P1, Dec 13 2026; deep fix 803a52c) | check:guest-pass-revoke "stalled revoke: no answer gives up within 25 s, shows the offline line and gives Revoke back" (the stub holds the "Stall test pass" revoke open). Red at 669c567; mutate.sh M7 (drop the `within` wrap) turns it red | A new busy or disabled state on an `api()` write, or any write sent with bare `api()` from a screen whose buttons wait on it |

## Addition to EC-77 (CI fix round, check:send-song openDm)

Not a new id. Append to EC-77's "Where it bit" cell (cooks/EDGE-CASES.md:83):

> guest-pass-revoke CI fix round for Deep verify 49162392856 at e6692d4 (Dec 13): check:send-song `openDm` tapped Settings' Messages row right after a reload, and src/settings.tsx shows it only once /api/me answers. Fixed test-only in 669c567: the update case holds /api/me 1.5 s (`SLOW_ME`) and `openDm` waits up to 15 s for the row.

Append to EC-77's "Trigger" cell: `, or edits scripts/check-send-song.ts openDm or SLOW_ME`.
