# share-follow: EDGE-CASES row, ready to paste

The pending row files claim up to EC-128 (shared-by-me holds EC-126 to EC-128). Paste this as EC-129, or the next free
id: grep cooks/EDGE-CASES.md and every reports/*/EDGE-CASES-row.md first.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|----|-----------|--------------|----------------------|----------------------------------------|
| EC-129 | A phone that keeps a band copy in step with its own library (share-follow) must never re-send a write blindly. `share-setlist` is not idempotent on the server, so a lost reply then a retry makes a second band setlist. A double tap on Share does the same. The phone must also not unshare an item it has not pulled yet (second phone) or one another account left on this phone. | share-follow cook, Dec 10 2026 (design; the Worker's share-setlist has no idempotency key) | check:share-follow "a lost reply and retry make one row", "two share taps make one band setlist", "500 seeds: second plan is empty" (lost replies, offline and 409 faults), "old shapes: ... a row another account left are never touched". | Any cook that syncs phone data into a band or room library, retries a write, or touches src/share-sync.ts, worker/room-library.ts share routes, or backup-then-send paths. |
