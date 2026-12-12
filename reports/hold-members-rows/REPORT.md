## HANDOFF
GOAL: A half-second hold on a Members row opens a menu: Message, Make admin or Remove admin, Remove from band (admins only, with a confirm).
DECIDED: Opus high (hard gate: permissions). Brian Dec 8 (m_mxeo4wzz66f9ff8db4 idea 5, m_mxequt5ued31976aba item 3). After hold-setlists-rows.
REJECTED: removing the visible Message, Make admin and Remove links; a schema change (stop and ask).
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF, ends with the evidence table.
SOURCE (8f233d3, Dec 11; re-read at your start head): src/band-page.tsx:269-290 (Message, Make admin, Remove); worker/room-members.ts:143 makeAdmin, :160 last-admin guard, :296 POST /api/bands/make-admin; worker/room.ts:171-175.
NEEDS TERRY: none
Ruled out: edits to src/hooks.ts or src/hold-menu.tsx.
Decisions locked (planning grill): member admin rights are not changed by the share owner rule.
Context budget: 200K
Changes: adds a hold menu on Members rows and POST /api/bands/remove-admin; every visible Members link and selector stays (pinned by bands:284-286, e2e-walks, ux-band-page).

# hold-members-rows: report

Branch `cook/hold-members-rows`, start head 0adbf3b (equal to `origin/mls-int-20261113`). Laptop cook (Windows, Edge as
`CHROME`), so no full `npm run verify`: only the new check and the briefed checks ran, one at a time.

Commits:
- `dcf4646` check:hold-members: new cases (red). 16 failed by name before any code change
  (L/…-hold-members-red.log, `q: [hold-members-red] exit=1`).
- `7838f3d` the feature: src/band-page.tsx, worker/room-members.ts, worker/room.ts.
- this report.

`L` = `C:/Users/guard/cooks/runs/My-Lead-Sheet_hold-members-rows_20261212-153804/tool-logs`.

## What changed

**Screen (src/band-page.tsx).** Each Members row is now a `MemberRow`. The visible name, Message, Make admin, Remove and
Yes, remove are unchanged in text, class, order and selector (`li > span:first-child`, `.friends-actions`). On another
player's row, the whole `li` takes `useHoldMenu` from src/hold-menu.tsx. A half-second hold anywhere on it opens the
menu, and so do a right-click and the menu key or Shift+F10 on one of its links. The hold works on the name and on a
link. The lift after a hold is swallowed, so it never fires Message or arms Remove (EC-50). While the menu is open, a
tap on one of the row's links only closes it. Your own row gets no menu.
- Everyone sees **Message**.
- An admin also sees **Make admin** (on a member, no confirm, the same request as the link) or **Remove admin** (on an
  admin), then **Remove from band** (danger).
- Remove admin asks "Remove {name} as admin?". Remove from band asks "Remove {name} from the band?". Both send through
  `read()` (src/within.ts), so with no answer they let go of the request at `READ_TIMEOUT_MS`. Offline, no answer or a
  refusal shows the band screens' own words (`message()`): "Can't reach the server…", "Only a band admin can do that.",
  "Make someone else admin first.". The role stays, and the choice reads Try again. Two taps send one request.
- On success the band view from the reply replaces the list, with no reload and no extra `/api/bands/open`, and a
  notice appears: "{name} is no longer an admin." or "Removed {name}.".
- The menu is the last child of the `li`, outside `span:first-child` and `.friends-actions`. The check asserts that
  both texts read the same with the menu open.

**Server (worker/room-members.ts, worker/room.ts).**
- New `bandRoom.removeAdmin` and `Room.removeAdmin` RPCs, and route `POST /api/bands/remove-admin { bandId, userId }`.
- The route is built like make-admin. `bandIdIn` takes the band id. `userIdIn` takes the user id, a string of 64
  characters or fewer, else 400. `signedIn` gives the caller, else 401. In the Room, `asAdmin` reads the caller's role
  from SQLite: not a member gives 403 not-a-member, a member gives 403 not-admin.
- The target must be active, else 404 not-found.
- Demoting an admin when they are the only active admin gives 409 last-admin, so the band always keeps an admin. That
  covers the last admin's raw self-demote, which the screen never offers.
- The SQL is one bound `UPDATE members SET role = 'member' WHERE user_id = ?`. There is no schema change.
- Demoting someone who is already a member changes nothing and returns the same view, so the same call twice gives the
  same band view.

## Decisions and notes
- **poteto-mode.** The brief says to load `/pstack:poteto-mode` first. The Skill tool refused: the skill has
  `disable-model-invocation` and only a person can start it. I worked without it and did not copy its workflow.
- **The hold target is the whole row**, not a new name button. That way, "lifting after a hold does not fire Message"
  is a real risk the check covers. It also keeps `li > span:first-child` byte-for-byte (check:bands:189,
  e2e-walks:355). The `li` gets `tabIndex=-1` so focus can go back to the row after Escape or an outside tap. The
  `li` drops `aria-haspopup` and `aria-expanded`, which a listitem doesn't take. The keyboard path is the row's own
  links, where the menu key opens the menu.
- **No live push of a role change** to the other phone, the same as the existing make-admin (`Room.makeAdmin` pushes
  nothing). "On both phones" is proven from each player's own `/api/bands/open`. The server still enforces on every
  admin route, so a demoted admin with a stale page is refused (403 not-admin) with the existing words.
- **Remove from band through `read()`.** If a remove that gave up at `READ_TIMEOUT_MS` still lands later, Try again
  gets 404 not-found, "That isn't in the band any more.". No duplicate is possible.
- **Lint.** package.json has no `lint` script (only `lint:report`). `npx eslint` on the four changed files reports 1
  error and 5 warnings (L/…-eslint.log). All six are in old `BandScreen` code. The base file alone gives the same 1
  error and 5 warnings (`git show origin/mls-int-20261113:src/band-page.tsx | npx eslint --stdin`, L/…-eslint-base.log,
  react-hooks/set-state-in-effect at base :170). My change adds none.
- **Mutations** (each restored with `git checkout`, tree clean after):
  - Remove `asAdmin` from `removeAdmin`: "member request gets 403" goes red (L/…-mut-asadmin.log, exit=1).
  - Disable the last-admin guard: "last admin cannot be demoted" goes red (L/…-mut-lastadmin2.log, exit=1).
  - My first try at the second mutation deleted the line and hit `tsc` TS6133 (L/…-mut-lastadmin.log). That run is
    not counted as a mutation result.
- **Install.** `npm ci` warned that the esbuild and workerd install scripts were not yet allowed. Build and Miniflare
  ran fine anyway.
- The Nov 13 plan was not available here. I found no disagreement between CLAUDE.md and this brief.
- Not run here (laptop rule): full `npm run verify`. CI Deep verify on Linux is the gate. Also ran, all exit 0:
  check:one-copy, check:portable.

- **Lint report.** `npm run lint:report` is the repo's watch-only lint and always exits 0. On this diff it prints
  `lint: 1 errors, 5 warnings`, all already at base in old `BandScreen` code; the whole repo has 223 errors and 138
  warnings. Format: the four existing files already fail prettier at base. My new scripts/check-hold-members.ts was
  formatted with prettier and re-run green (L/…-hold-members-fmt.log, exit=0). I did not rewrite old effects to silence
  rules they already broke, because that would change behaviour outside this brief.

## QUESTIONS
None. No existing check went red, so there is no REPIN-NEEDED.

## Evidence

| Objective | One proof | Result |
|---|---|---|
| hold opens menu | check:hold-members "hold opens the member menu" | ok in 3 runs at 7838f3d (L/…-hold-members-1, -2, -3 .log, `exit=0` each); red at dcf4646 (L/…-hold-members-red.log, `exit=1`) |
| remove admin | check:hold-members "Remove admin makes them a member on both phones" | ok in 3 runs at 7838f3d (`exit=0` each); red at dcf4646 |
| last admin kept | check:hold-members "last admin cannot be demoted" | ok in 3 runs (`exit=0` each); red at dcf4646; red with the guard disabled (L/…-mut-lastadmin2.log, `exit=1`) |
| server decides | check:hold-members "member request gets 403" | ok in 3 runs (`exit=0` each); red at dcf4646; red without `asAdmin` (L/…-mut-asadmin.log, `exit=1`) |
| failure cases | check:hold-members "a member sees Message only", "Cancel changes nothing", "a 20 px drag opens nothing", "lifting after a hold does not fire Message (EC-50)", "offline Remove admin…", "Remove admin with no answer…", "refused Remove admin…" | ok in 3 runs (`exit=0` each); each red at dcf4646 |
| screens | check:hold-members "screens: 360-1280 px, light and dark, touch and mouse: 44 px rows and links, 48 px choices, menu on screen" | ok in 3 runs (`exit=0` each) |
| no regressions | check:bands, check:sql-audit, check:ux-band-page, check:e2e-walks, one at a time | `exit=0` each at the 7838f3d tree (L/…-bands, -sql-audit, -ux-band-page, -e2e-walks .log); build `exit=0` (L/…-build.log) |
