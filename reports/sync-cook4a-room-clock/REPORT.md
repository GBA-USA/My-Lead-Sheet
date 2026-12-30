# sync-cook4a-room-clock

DRAFT, written while the last checks run. The results table is filled in at the end.

REPIN-NEEDED check:gig-mode-sync-fixes:394 S2 waits for the word "Wi-Fi" on an auto gig. An auto gig no longer opens a direct link. S2r covers the new behavior.
REPIN-NEEDED check:gig-mode-sync-fixes:813 B1 drops only the leader's ping answers. The Room now says that the leader is still there, so the strip stays right. B1r drops the leader's heartbeats too.
