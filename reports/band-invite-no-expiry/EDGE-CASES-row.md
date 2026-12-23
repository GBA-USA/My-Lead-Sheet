# EDGE-CASES rows: band-invite-no-expiry

| Area | Edge case | Behavior | Covered by |
|---|---|---|---|
| Band invite links | Fractional `CODE_MINUTE_MS` (e.g. `0.001`) | `lengthMs = Math.round(minter.minutes * (Number(c.env.CODE_MINUTE_MS) || MINUTE_MS))` keeps `expires_at` an integer matching `src/code-link.ts` `PAYLOAD` and guarantees `expires_at - created_at === lengthMs` for reuse. | `check:ux-invite-links` ("The Short Band"), `check:band-invite-forever` case 2 |
| Band invite reuse | Live legacy 7-day `band` row exists when maker asks for a new band invite | Reuse query requires `expires_at - created_at >= lengthMs`, so the 7-day code is left live (still joins until its end, then `code-ended`) and a distinct 10-year code is minted. | `check:band-invite-forever` case 3 |
| Band invite reset & removal | Both a live legacy 7-day band code and a new 10-year band code exist | `POST /api/bands/reset-link` stops both (`stopped === 2`). Removed member is refused `code-removed` on the 10-year link until a new link is minted after Reset link. | `check:band-invite-forever` cases 4, 6 |
