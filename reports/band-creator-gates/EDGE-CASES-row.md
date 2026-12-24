# EDGE-CASES rows: band-creator-gates

| Area | Edge case | Behavior | Covered by |
|---|---|---|---|
| Band creator gates | A band admin, member, removed member or stranger asks for the band's invite or resets its link | `POST /api/codes` `kind: "band"` and `POST /api/bands/reset-link` answer `403 not-creator` with no names in the body. On the phone, Invite and Show as QR send no `/api/codes` request and say "Only <creator's name> can invite to this band. Ask them for the link." | `check:band-creator-gates` cases 1, 3, 8, 9 |
| Band creator gates | The creator is demoted to member, then leaves | While still in the band they keep minting, sharing and resetting the link. Once they leave, their never-ending link answers `410 code-stopped`. | `check:band-creator-gates` cases 2, 4; `check:hold-members` demoted-creator cases |
| Band creator gates | A 7-day band link an admin made before the gate | Joins while that admin stays an active admin, answers `code-stopped` once they are demoted and `code-ended` at its own end. Never killed early, never extended. | `check:band-creator-gates` case 5 |
| Band creator gates | A non-creator assigns a setlist to the band | `share-setlist` answers `403 not-creator`. A setlist a member shared before the gate still takes `edit-setlist` and `unshare-setlist` from that member, and `not-yours` from the creator. | `check:band-creator-gates` cases 6, 7 |
| Band creator gates | A player in bands who created none of them opens Share with a band in the builder | No band rows. The builder says "Only a band's creator can share setlists to it.", not the no-band words that send them to Bands to join. | `check:band-creator-gates` case 10 |
