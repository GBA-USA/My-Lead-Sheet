# EDGE-CASES row: band-perms-server

EC-271 was the next free id on Dec 28 2026, counting unpasted rows in other worktrees. Check it again before pasting.

| EC-271 | An app from before a field existed saves the whole item without that field, and the save wipes what a newer app stored. A setlist edit with no `keys` must keep the stored keys, also when the old app names a chart by the id it was shown and not the id stored. | band-perms-server, adding `band_setlists.song_keys`. Extends EC-26 to the Worker. | check:band-db-truth `keys-kept` and `keys-duplicate-chart`; the `keyswipe` mutant turns both red. | any cook that adds a column or field to an edit route |
