# EDGE-CASES rows: band-creator-flag

| Area | Edge case | Behavior | Covered by |
|---|---|---|---|
| Band creator flag | A band admin who did not create the band (`meta.created_by !== userId`) | Receives `created: false` in both `GET /api/bands` and every `BandView` reply, and their member row carries no `creator` field. | `check:band-creator` case 4 |
| Band creator flag | The band's creator leaves (after another admin exists) | `BandView.createdBy` remains the creator's `userId`, no row in `members` carries `creator: true`, and no active member receives `created: true`. | `check:band-creator` case 5 |
| Band creator flag | DM room (`meta.kind !== "band"`) | `bandRoom.summary` returns `null` and `bandRoom.view` refuses `no-band`, matching the HTTP `bandIdIn` guard so DM rooms never yield a band view or summary. | `check:band-creator` case 6 |
