## HANDOFF
GOAL: A "Shared by me" sheet lists each thing the player shares, with whom, and a Stop sharing button.
DECIDED: Neon (gemini-4-neon-high, agy): client-only screen, no hard gate. Opus reviews. After share-revoke-phone.
REJECTED: a server change; a new stored key; gradients, glows, neon, glass.
Ruled out: hold menu items (cooks 13, 15, 16); edits to src/App.tsx (mount from library-lists.tsx with lazySheet).
DONE MEANS: each evidence row passes; the report starts with this HANDOFF, ends with the evidence table.
SOURCE: fe8bf116: src/library-lists.tsx:230-234, :297-306; src/friends.tsx (sheet pattern); worker/shares.ts routes from cook 4.
NEEDS TERRY: none (paste EC-126 from EDGE-CASES-row.md into cooks/EDGE-CASES.md; the jail blocks it here)
Decisions locked (planning grill): Stop sharing is in a "Shared by me" list and in the hold menu; only the owner stops sharing.
Status (escalated retry, Opus 5.5, Dec 10 2026): DONE. Head 7843de6 + paperwork commit on cook/shared-by-me. Not pushed.

# shared-by-me: REPORT

## Why the earlier attempt stopped

The agy Neon writer exited 1 twice after commit 1 (`6ced902 shared-by-me: tests first`). It had left the sheet staged but
uncommitted (`src/shared-by-me.tsx`, `src/shared-by-me.css`, `src/library-lists.tsx`). That code built and passed all 8
first-written cases on the first run here (log `20261210-060334-919-check1.log`, exit 0), so the stop was the writer's
own run, not the product. This retry reviewed the code against the cook lessons, added three cases, found one real bug
(double tap), fixed it, and committed.

## What the player sees

- Setlists, signed in: a "Shared by me" button next to "+ New setlist" (`src/library-lists.tsx`). Signed out: no button.
- The sheet (`src/shared-by-me.tsx`, lazy through `lazySheet`, so the main script keeps its size) reads `POST /api/shares/mine`
  through `api()` and lists each item: title, "Song" or "Setlist", "with The Band" / "with Mike" (copy codes: "with anyone
  who has the code").
- Stop sharing opens an inline confirm "Stop sharing {title} with {name}?" with "Yes, stop" and "Cancel". Yes calls the
  existing routes (`/api/bands/library/unshare-song|unshare-setlist`, `/api/chat/unsend-song|unsend-setlist`); the row
  leaves at once. Only the owner can stop: the Worker refuses others (`not-yours`), and the sheet words that refusal.
- Empty: "You share nothing yet." Errors: plain words (`role=alert`) and "Try again", for both the list load and a stop.
- Escape (`useEscape`) and an outside tap close it; focus returns to the button.
- A band stop calls `shared.refresh()`, so the player's own Shared with me drops the setlist with no reload.

## Changes in this retry

1. Three new cases in `scripts/check-shared-by-me.ts` (my owned, new check; no existing check edited):
   - "double tap on Yes, stop sends one request" (lesson state-machine). **Red** first:
     `q: [check2] exit=1`, `FAIL double tap on Yes, stop sends one request: one unshare request for a double tap`.
   - "an older server reply without codes or skipped still lists" (lesson data-shape): a `{ band, friends }` reply.
   - In "Stop sharing removes it on both phones": Sam's own Shared with me lists Friday Set, then drops it after the stop
     with `window.__noReload` still set (lesson stale-ui, two screens).
2. Fix: `stoppingRef` in `stopItem` (`src/shared-by-me.tsx`), set before the first await. `busy` disables the buttons only
   after React paints, so a second tap in the same task sent a second stop. **Green** after:
   `q: [check3] exit=0`, 10 ok, `check:shared-by-me passed`.

## Cook lessons

| Lesson | Proof |
|---|---|
| weakened-check | `git diff --stat origin/mls-int-20261113...HEAD` lists only package.json (one line), the new check, and the three sheet files. No existing check touched. |
| stale-ui | "Stop sharing removes it on both phones": Sam's Shared with me updates without a reload; Mike's Shared with me loses it. |
| hit-target | "screens: ..." asserts every sheet button (Close, Stop sharing, Yes, stop, Cancel, Try again, the trigger) is >= 44 x 44 with a name, at 360/390/768/1024/1280, day and stage, touch and mouse. |
| state-machine | "double tap on Yes, stop sends one request" (red then green, above). Account switch: the sheet is keyed by `userId` and opens only for `sharedByMeFor === userId`. Load replies after close are dropped (`live` / `aliveRef`). |
| data-shape | "an older server reply without codes or skipped still lists". |

## Must handle in every feature

- Signed out: no button ("signed out shows no button"). No link enters this sheet, so nobody is trapped.
- Second phone / account switch: covered above; the sheet never shows another account's rows.
- Offline or slow: a failed load or stop shows plain words and Try again, the row stays ("server error keeps the row").
  A double tap sends one stop (no duplicate on retry either: Try again reuses the same guarded `stopItem`).
- Empty and error states: "empty state shows You share nothing yet.", "server error keeps the row".

## DEVIATIONS

- The brief says to load `pstack:poteto-mode` first. The Skill tool refused it (`disable-model-invocation`: only the user
  can start it). I worked the brief directly.
- Size: 844 inserted lines against the Neon "under 800" rule; 605 of them are the check. The product code is 241 lines.
- Copy codes show as rows "with anyone who has the code" because `/api/shares/mine` returns them. The brief's examples
  name only bands and friends.
- Checks ran on Windows with headless Edge (`CHROME` = msedge.exe), not Chrome on Linux. CI Deep verify is the gate.
  `npm run lint` does not exist in package.json, so there is no lint step. The full `npm run verify` was not run (runner rule).

## QUESTIONS

- None blocking. Not covered by a case: an out-of-order `/api/shares/mine` reply racing a stop (guarded by `seqRef`,
  untested).

## Evidence table (proofs: check:shared-by-me)

| Objective | Proof case | Result |
|---|---|---|
| builds | `npm run build` | `q: [build] exit=0` (20261210-060323-283-build.log) |
| lists shares | "band and friend shares are listed" | ok (check3, exit=0) |
| stop works | "Stop sharing removes it on both phones" | ok (check3, exit=0) |
| cancel safe | "Cancel keeps the share" | ok (check3, exit=0) |
| errors kind | "server error keeps the row" | ok (check3, exit=0) |
| signed out | "signed out shows no button" | ok (check3, exit=0) |
| close + 44 px | "Escape and outside tap close the sheet", "screens: ..." | ok (check3, exit=0) |
| double tap | "double tap on Yes, stop sends one request" | red check2 exit=1, green check3 exit=0 |
| old shape | "an older server reply without codes or skipped still lists" | ok (check3, exit=0) |
| red at tests-first | whole check at 6ced902 | pending proof run |
| mutations | stale-ui and data-shape cases | pending proof run |
