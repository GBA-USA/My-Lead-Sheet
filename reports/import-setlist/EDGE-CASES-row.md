# import-setlist: EDGE-CASES row, ready to paste

The pending row files claim up to EC-131. Paste this as EC-132, or the next free id: grep cooks/EDGE-CASES.md and every
reports/*/EDGE-CASES-row.md first.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|----|-----------|--------------|----------------------|----------------------------------------|
| EC-132 | A two-step action (send a write, then read back what it made) must remember that the write landed. When only the read fails, the screen must say the write happened, give a retry that only reads, and map a 401 on that read to sign-in words, not offline words. A list the screen took in before the write (a prop) still shows the old row, so tapping that row again must lead to the same read-only retry, never a second write. | import-setlist self-check fix pass 1, Dec 10 2026 (the Setlist step said "Can't reach the server" after the band already had the setlist, and Public ran the share again) | check:import-setlist "a share that lands, then its read fails (offline) ..." and "(signed-out) ...", plus "a setlist the band can't take says why and asks nothing" and "an offline or signed-out share says so and plans nothing" | Any screen that shares, sends or creates on the server and then reads the result back before going on (Plan a gig's Setlist step, the setlist builder's share, band-library shares). |
