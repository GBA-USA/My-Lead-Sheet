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
- Self-check fix pass 1: `1244a4b` three new two-player cases (red), `89ef609` the fix (src/band-page.tsx), then
  this report, FIX-PROOF.txt and EDGE-CASES-row.md. See "Fix pass 1" below.
- Laptop fix pass 2: `5e39182` four new cases (red), then one commit with the fix (src/band-page.tsx) and this
  paperwork. See "Fix pass 2" below.
- Laptop deep fix pass 3: `801b05d` two new cases (red), `5b9193f` the fix (src/band-page.tsx, src/codes.tsx), then
  paperwork-only commits (reports/ only) from `9d95cbe` on, including `681c071` and `aa05d1a`. The head is the last
  of them, and `git diff --stat 5b9193f..HEAD` lists only reports/ files. See "Fix pass 3" below.

`L` = `C:/Users/guard/cooks/runs/My-Lead-Sheet_hold-members-rows_20261212-153804/tool-logs`.
`L2` = `C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-hold-members-rows-self-fix1_20261212-162205/tool-logs`.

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

## Fix pass 1

**P2 stale-ui (band-page.tsx:646), fixed.** A demoted admin's open page kept `isAdmin`, "Admin" on their row, Invite
admin links, Make admin, Remove, Band settings and the admin menu choices until they left Members. Every tap got
"Only a band admin can do that." and nothing re-read the band. Root cause: the page only learns its role from
/api/bands/open on open, and no refusal path read it again. Fix, in one place: `failed` re-reads /api/bands/open when
the refusal is in `OUT_OF_DATE` (`not-admin`, `last-admin`, `not-found`), the three answers that mean the page's band
is out of date. The re-read swallows its own failure, so it cannot loop. `MemberMenu.send` sends those refusals to the
page and closes the menu, because Try again cannot fix a refusal. Try again stays for offline and no answer.
The row links (Make admin, Remove) already went through `failed`, so they catch up the same way.
Side effect: a `not-found` from a song, gig or note route on this page also re-reads the band once. That is harmless, since /api/bands/open never answers with these three reasons, so it cannot loop.

**P3 timed-out Remove that landed, fixed by the same change.** Try again (or a second Remove) gets 404 `not-found`; the
menu closes, the page says "That isn't in the band any more." and the re-read drops the row.

Red at `1244a4b` (code unchanged): all three new cases fail by name, `q: [hold-members-stale-red2] exit=1`
(L2/20261212-162644-13533-hold-members-stale-red2.log). The page showed the words but kept "Sam RiveraAdmin", and the
menu stayed open. The first red try (`[hold-members-stale-red] exit=1`) failed on a hard-coded row count under
`HOLD_ONLY`; the cases now read the count from the server, so they also run alone.

Nits:
- RUN-LOCAL check:band-library and check:chat: run at the fix head and added to the evidence table.
- `.hold-menu-row` `user-select: none`: not changed. On a phone, selecting text is a long press, the same gesture
  that opens the menu; letting both run would put the system selection bar over the menu (inferred, not run). Left
  for the owner if copying names matters more.
- check-sql-audit.ts admin-only list: not changed. It is an existing check outside this brief's files, and the
  route is covered by check:hold-members (403, 400, quoted ids) with one bound `?`. CoS can add the line.
- make-admin pushes nothing (pre-existing): not fixed. A promotion produces no refusal, so this fix does not reach it;
  the promoted player sees admin links on their next open of the page. It needs a push or a poll, which is a
  separate change.

## Fix pass 2 (laptop check of PR #233 at 452b365)

`L3` = `C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-hold-members-rows-fix_20261212-181110/tool-logs`.

**Exact failing item: P2 stale-ui src/band-page.tsx:224, a demoted admin's Invite copies a dead link. FIXED.**
Red cases in `5e39182`. The fix and this paperwork are in the commit after it.
- Root cause: the page learned its role from /api/bands/open only on open, on a return to the band view, and after an
  admin tap was refused. Invite never asks the server, so nothing refused it and the stale `isAdmin` and
  `invite.shown` stood.
- Fix, src/band-page.tsx only. One `reread()` is now the only way the page reads the band. `failed`, the return to the
  band view, a new listener for the page coming back into view (`visibilitychange`), and Invite all use it.
- Invite asks the server on every tap. With no share sheet, Invite copies only after the answer. If this player is no
  longer an admin, it copies nothing, says "Only a band admin can do that. Ask an admin to send you the link.", and
  the page drops Admin from their row, the admin links and Band settings, with no reload. With no signal it copies
  the link this phone holds, as before.
- A share sheet must open inside the tap (iOS). check:ux-band-page pins this ("navigator.share ran inside the tap,
  before any await"), so the sheet still opens first. Then the same words and the same catch-up follow. A second tap
  shares nothing.
- Back in view after the phone was down, the page reads the band again. A demotion made meanwhile shows before Invite
  is tapped, and the share sheet does not open.
- Server pin: a band code made by an admin who is later demoted is 410 `code-stopped` for both
  `/api/bands/code` (preview) and `/api/bands/join`. The admin's own code still previews 200, so the stop is about
  the demotion.

New cases in check:hold-members:
- "a band code made by an admin who is later demoted is code-stopped" (server).
- "demoted on another phone: Invite copies no dead link and the page catches up". It first proves an admin's Invite
  copies the link.
- "demoted on another phone: the share sheet still opens in the tap, then the page says only an admin can invite".
- "demoted on another phone: coming back to the page shows the band as it is now".

Proof:
- Red at `5e39182` (product code as at 452b365): the three screen cases fail by name,
  `q: [hold-invite-red] exit=1` (L3/20261212-181521-16140-hold-invite-red.log). The server case passes there, since
  the server already refused. Deleting `|| inviter.role !== "admin"` from `preview` turns it red,
  `q: [mut-inviter-role] exit=1` (L3/20261212-181701-16174-mut-inviter-role.log), tree restored.
- Green at the fix: whole check, 25 ok and 0 FAIL in each of two runs, `q: [hold-members-green-1] exit=0`
  (L3/20261212-182011-16334-hold-members-green-1.log) and `q: [hold-members-green-2] exit=0`
  (L3/20261212-182426-16430-hold-members-green-2.log).
- check:ux-band-page exit=0, 21 ok (L3/20261212-182300-16364-ux-band-page.log). It is not named in the finding. I ran it
  because this fix changes the Invite code it pins (share inside the tap, Link copied). `npm run build` exit=0
  (L3/20261212-181905-16280-build.log). Nothing else ran. No full suite and no `npm run verify`.

Limits, said plainly:
- Share-sheet phones only: if the demotion lands while the page stays in view, the sheet can still carry the old link,
  because it must open before any answer. The page says so right after and refuses the next tap. Only a push from the
  Room could close that gap, and even a push leaves a short one. That is a bigger change than this round allows.
- With no answer, the copy waits up to READ_TIMEOUT_MS (15 s). After about 5 s a browser may refuse a clipboard write
  that is no longer inside the tap, and then no "Link copied" shows (inferred, not run).
- Each Invite tap and each return to view costs one /api/bands/open read. The "no reload of the band" count in
  "Remove admin makes them a member on both phones" still holds, since that case neither taps Invite nor hides the
  page.
- The back-in-view case fires `visibilitychange` on a visible page. Headless Edge cannot hide the tab, and the handler
  reads only `visibilityState === "visible"`.
- Lint: `npx eslint src/band-page.tsx` has 1 error at the head (react-hooks/set-state-in-effect on the
  `reloadLibrary` effect, line 175 at 452b365) and the same 1 error here. This fix adds one exhaustive-deps warning
  on the new mount-only effect, the same pattern as the file's other mount effects.

Nits from this check: none is on this round's list of exact failing items, so none was changed. The re-promote nit
(Sam's pre-demotion link works again after Make admin) is an owner call. Reset link is the tool that ends it for good.

## Fix pass 3 (laptop deep fix of PR #233 at 206b70d)

`L4` = `C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-hold-members-rows-fix-deep_20261212-185726/tool-logs`.

**Exact failing item: P2 stale-ui src/band-page.tsx:472, a demoted admin's open Show as QR still copies a dead link.
FIXED in `5b9193f`, proven by check:hold-members.** Red cases in `801b05d`.
- WHY NOT for the Share half of the CoS wording ("nothing copied and 410 path unreachable"): Copy link copies
  nothing once the role is gone. Share link cannot meet the same bar, because the share sheet must open inside the
  tap (iOS refuses a later one), before the server answers. The sheet carries the old link once. The page then refuses
  and closes the view, and the next tap shares nothing. This is the share-sheet limit already accepted in fix 2.
- Root cause: fix pass 2 put the "still an admin?" question inside `shareInvite`, so only the header Invite asked it.
  Show as QR's Copy link and Share link live in the shared `ShowCode` (src/codes.tsx) and sent `shown.link` at once.
  Nothing on that view asks the server, and the return-to-band re-read runs only for the band view.
- Fix: the question is now one function, `asAdmin(send, sheet)` in src/band-page.tsx. The header Invite and Show as
  QR's two buttons all call it. `ShowCode` takes an optional `gate`, and the band page passes `asAdmin`. A copy waits
  for /api/bands/open. A share sheet still opens inside the tap (iOS), then the answer follows.
- Once the role is gone, the page goes back to the band view and says "Only a band admin can do that. Ask an admin
  to send you the link.". The QR code leaves the screen, and the page drops Admin from Sam's row, the admin links
  and Band settings, with no reload. The header Invite tapped from the QR view now closes that view the same way.
- Every other `ShowCode` (friend codes in src/friends.tsx, setlist codes in src/setlist-code.tsx) has no `gate` and
  sends at once, as before. Neither kind belongs to a role this branch can take away.

Sweep of every place that copies or shares a band code (`kind: "band"` in src/): the header Invite (`invite` in
`useCode`, src/band-page.tsx:76) and Show as QR (`ShowCode request={{ kind: "band" }}`). Both now go through
`asAdmin`. No other src/ file asks for or shows a band code. The grep covered every import from src/codes.tsx
(`ShowCode`, `useCode`, `shareLink`), every `clipboard.writeText`, every `/api/codes` call and every `kind: "band"`.
The other surfaces that go through `ShowCode` or `useCode` are friend codes (src/friends.tsx:235), the band setlist
code (src/setlist-code.tsx:56, `kind: "band-setlist"`), the personal setlist code (src/setlist-code.tsx:129,
`kind: "my-setlist"`) and the sync check (src/sync-bandmate.tsx:269, `sync-check`). Guest passes take another path.
They are made through `POST /api/bands/guests/create` (src/guest-pass.tsx:197) and shared with `shareLink` (:166). No
src/ file asks for a `gig` code.

Worker side of the sweep (read, not run). Of the kinds in `MINTERS` (worker/codes.ts:56-64), only `band` stops
working when its maker loses the admin role. `bandRoom.preview` refuses `code-stopped` unless the maker is still an
active admin (worker/room-members.ts:120-124), and `join` calls it first (:129). The other codes only check the
opener when they are redeemed:
- `gig` mints only for an admin (`requireGigAdmin`, worker/room-gig.ts:419-423), but `POST /api/bands/gig/code`
  (:616-621) goes to `viaLink` (:382-387). That checks only that the opener is active and on the lineup or an admin.
- `band-setlist` is made by any member who may pass the setlist on, not only an admin (`bandSetlistTarget`,
  worker/room-library.ts:740-745, `mustAllow(..., "public")`). It redeems through `POST /api/bands/setlist-code`
  (:857-862) and `openSetlistByCode(opener, setlistId)`. The maker is never read.
- Guest passes (`kind: "guest"`, src/guest-pass.tsx) are made by an admin (worker/room-guest.ts:167-168). `claim` and
  `open` go through `usable` (:153-162), which checks pass, claim, revoke and gig state, never `created_by`'s role.

So a gig link, band setlist code or guest pass shown before a demotion stays live afterward. None of them becomes
the dead link this finding is about, and none needs a new case or a gate.

New cases in check:hold-members, both two-player (Terry demotes Sam through the API while Sam's Show as QR is open):
- "demoted on another phone: Show as QR's Copy link copies no dead link and the page catches up". First it proves
  Ann's preview of the shown link is 200 "Porch Band", then 410 `code-stopped` after the demotion, with the QR view
  still open. Then Sam taps Copy link. The clipboard stays empty, the page shows the words and catches up, and no
  QR code is left on screen.
- "demoted on another phone: Show as QR's Share link opens in the tap, then the page says only an admin can invite".
  Same setup. The share sheet opens inside the tap, then the same words and catch-up follow and the QR view closes.

Proof (L4):
- Red at `801b05d` (product code as at 206b70d, dist built from it): both cases fail by name,
  `q: [hold-qr-red-headbuild] exit=1` (L4/20261212-190739-16983-hold-qr-red-headbuild.log). The setup asserts
  (preview 200, then 410, view still "invite") pass there, so the red is the missing check on the tap.
- Green at `5b9193f`: whole check, 27 ok and 0 FAIL, `q: [hold-members-green] exit=0`
  (L4/20261212-190918-17052-hold-members-green.log). The fix-2 Invite cases stay green.
- Mutant: with `gate={asAdmin}` deleted from the band page, both new cases fail, `q: [mut-no-gate] exit=1`
  (L4/20261212-191643-17239-mut-no-gate.log). Tree restored and rebuilt.
- Neighbours, because src/codes.tsx is shared and the header Invite was refactored: check:join-links exit=0
  (L4/20261212-191204-17087-join-links.log, incl. "invite page shows the full link text and a Copy link button" and
  "when the clipboard is refused, Copy link selects the link"), check:codes exit=0 (L4/20261212-191352-17116-codes.log),
  check:ux-band-page exit=0 (L4/20261212-191446-17179-ux-band-page.log, pins share inside the tap and Link copied),
  check:one-copy exit=0 (L4/20261212-191425-17145-one-copy.log), `npm run build` exit=0
  (L4/20261212-191803-17293-build-fix2.log). Nothing else ran. No full suite and no `npm run verify`.
- Lint: `npx eslint src/band-page.tsx src/codes.tsx` gives 1 error and 13 warnings at 206b70d and the same at the fix
  (L4/…-eslint-head.log, L4/…-eslint-fix.log). The error is the old `reloadLibrary` effect.

Limits, said plainly:
- The QR code on screen is not a tap, so nothing asks the server while it is only shown. If Sam is demoted and a
  bandmate scans his still-open QR in person, the bandmate gets the 410 "This code was stopped" message. The page
  catches up on Sam's next tap or when his phone comes back into view. Closing that fully needs a Room push, as in the
  fix-2 share-sheet limit.
- The share-sheet limit from fix 2 now covers Show as QR's Share link too. The sheet opens in the tap with the old
  link, then the page refuses and closes the view.
- (inferred, not run) Show as QR's Copy link now writes the clipboard after a network wait, for every admin and on
  every browser, Safari and iOS included. Safari may refuse a clipboard write made after an await. If it does, the
  existing fallback shows "Select the link above and copy it." (pinned in check:join-links, "when the clipboard is
  refused, Copy link selects the link"), and nothing is copied silently.

Nits: none is on this round's list of exact failing items, so none was changed.

## QUESTIONS
None. One change to this branch's own new check, made on purpose: "refused Remove admin: plain words, role stays"
used to assert the question stays up with the words in the menu. A `not-admin` refusal now closes the menu, so the
case asserts the menu closes, the page shows the same words, and the band is read again (a stronger assert), and keeps
its role and list asserts. No other check changed.

## Evidence

| Objective | One proof | Result |
|---|---|---|
| hold opens menu | check:hold-members "hold opens the member menu" | ok in 3 runs at 7838f3d (L/…-hold-members-1, -2, -3 .log, `exit=0` each); red at dcf4646 (L/…-hold-members-red.log, `exit=1`) |
| remove admin | check:hold-members "Remove admin makes them a member on both phones" | ok in 3 runs at 7838f3d (`exit=0` each); red at dcf4646 |
| last admin kept | check:hold-members "last admin cannot be demoted" | ok in 3 runs (`exit=0` each); red at dcf4646; red with the guard disabled (L/…-mut-lastadmin2.log, `exit=1`) |
| server decides | check:hold-members "member request gets 403" | ok in 3 runs (`exit=0` each); red at dcf4646; red without `asAdmin` (L/…-mut-asadmin.log, `exit=1`) |
| failure cases | check:hold-members "a member sees Message only", "Cancel changes nothing", "a 20 px drag opens nothing", "lifting after a hold does not fire Message (EC-50)", "offline Remove admin…", "Remove admin with no answer…", "refused Remove admin…" | ok in 3 runs (`exit=0` each); each red at dcf4646 |
| screens | check:hold-members "screens: 360-1280 px, light and dark, touch and mouse: 44 px rows and links, 48 px choices, menu on screen" | ok in 3 runs (`exit=0` each) |
| stale page after demotion (fix 1, P2) | check:hold-members "demoted on another phone: a refused Make admin link brings the page up to date", "demoted on another phone: a refused hold-menu choice closes the menu and brings the page up to date" | red at 1244a4b (L2/…-hold-members-stale-red2.log, `exit=1`); ok at 89ef609, whole check (L2/…-hold-members-green-1.log, `exit=0`) and again at 2ff241c (L2/…-hold-members-green-2.log, `exit=0`); the three cases alone at 2ff241c (L2/20261212-163754-14148-hold-members-stale-red.log, `exit=0`, label reused from the red run); red with the re-read line removed, 4 cases incl. "refused Remove admin" (L2/…-mut-no-reread.log, `exit=1`), tree restored |
| removed member, Remove again (fix 1, P3) | check:hold-members "a member who already left: Remove from band says so and the row goes" | red at 1244a4b (same log, `exit=1`); ok at 89ef609 (same green log, `exit=0`) |
| neighbours (fix 1) | check:band-library, check:chat (incl. "Message from a band's Members list opens the DM"), check:ux-band-page, check:bands | chat, ux-band-page, bands `exit=0` at 2ff241c (L2/…-fix1-chat, -fix1-ux-band-page, -fix1-bands .log). band-library `exit=1` once (L2/…-fix1-band-library.log: "the shared song is on the band's Songs" read empty right after the Shared notice) while my hold-members run overlapped it; rerun alone `exit=0`, 14 ok (L2/…-fix1-band-library-rerun.log). Load flake, not this change: that step raises no refusal, so `failed` never runs |
| no regressions | check:bands, check:sql-audit, check:ux-band-page, check:e2e-walks, one at a time | `exit=0` each at the 7838f3d tree (L/…-bands, -sql-audit, -ux-band-page, -e2e-walks .log); build `exit=0` (L/…-build.log) |
| demoted admin's Invite (fix 2, P2 src/band-page.tsx:224) | check:hold-members "demoted on another phone: Invite copies no dead link and the page catches up", "demoted on another phone: the share sheet still opens in the tap, then the page says only an admin can invite", "demoted on another phone: coming back to the page shows the band as it is now" | red at 5e39182 (L3/20261212-181521-16140-hold-invite-red.log, `exit=1`, all three by name); ok at the fix, whole check twice (L3/…-hold-members-green-1.log and -green-2.log, `exit=0` each, 25 ok, 0 FAIL) |
| demoted admin's code stops (fix 2, server) | check:hold-members "a band code made by an admin who is later demoted is code-stopped" | ok at 5e39182 and at the fix (same logs); red with `inviter.role !== "admin"` deleted from `preview` (L3/20261212-181701-16174-mut-inviter-role.log, `exit=1`), tree restored |
| no regressions (fix 2) | `npm run build`, check:ux-band-page (pins share inside the tap and Link copied) | build `exit=0` (L3/20261212-181905-16280-build.log); ux-band-page `exit=0`, 21 ok (L3/20261212-182300-16364-ux-band-page.log) |
| demoted admin's open Show as QR (fix 3, P2 src/band-page.tsx:472) | check:hold-members "demoted on another phone: Show as QR's Copy link copies no dead link and the page catches up", "demoted on another phone: Show as QR's Share link opens in the tap, then the page says only an admin can invite" | red at 801b05d with dist built from 206b70d (L4/20261212-190739-16983-hold-qr-red-headbuild.log, `exit=1`, both by name); ok at 5b9193f, whole check, 27 ok, 0 FAIL (L4/20261212-190918-17052-hold-members-green.log, `exit=0`); red with `gate={asAdmin}` deleted (L4/20261212-191643-17239-mut-no-gate.log, `exit=1`), tree restored |
| no regressions (fix 3) | `npm run build`, check:join-links, check:codes, check:ux-band-page, check:one-copy | `exit=0` each at 5b9193f (L4/…-build-fix2, -join-links, -codes, -ux-band-page, -one-copy .log) |

## Fix pass 4 (round 4, from 599e2bc): offline Copy link pinned on Show as QR and on the header Invite

Source: state\verify-hold-members-rows-pr233-findings.md, the one P2 (test gap). No committed case took Copy link
offline, so deleting src/band-page.tsx:259 (`else if (!sheet) send();`) silently broke offline Copy link with every
check green. The product is unchanged. This round touches only scripts/check-hold-members.ts (b15804f, 56 lines
added, 0 removed) and this folder. Logs are in round4/.

New cases (Sam is still admin and the phone has no share sheet, `copyOnly()`):
- "offline: Show as QR's Copy link still copies the shown link and the view stays open". Show as QR opens online.
  Then `offline(true)` and a tap on Copy link. `until` sees `__copied` set. It starts with `${origin}/c/`, equals the
  link on screen, the button says Copied, `viewName()` is still "invite" and the page error is empty.
- "offline: the header Invite still copies the band's link". Invite first copies online (one more tap only if the
  first said "Making the link"), then `__copied` is reset. Then `offline(true)` and a tap on Invite. `until` sees the
  same link copied, the notice says "Link copied", the view is "band" and the page error is empty.
Both wait with `until` (5 s cap offline), with no fixed sleep. In `finally` each runs `realNavigator()` and
`offline(false)`, then `tidy()` and `openPorch()`. The 4 s latency case stays out of this round, as briefed.

Not done: the brief asked to load the pstack poteto-mode skill first. The Skill tool refused it
(disable-model-invocation, only a user can start it), so this round followed the brief without it.
No lint script in package.json, so none was run. No full suite and no `npm run verify`.

| Objective | One proof | Result |
|---|---|---|
| case (a) can fail | Mutant (round4/mutant.diff): src/band-page.tsx:259 deleted alone, rebuilt (round4/mutant-build.log, `exit=0`). `HOLD_ONLY="^offline: Show as QR"` | `q: [mutant-a] exit=1` (round4/mutant-a.log): "FAIL offline: Show as QR's Copy link … timed out waiting for the shown link copied offline" |
| case (b) can fail | Same mutant, `HOLD_ONLY="^offline: the header Invite"`. Whole check under the mutant too | `q: [mutant-b] exit=1` (round4/mutant-b.log): "FAIL offline: the header Invite … timed out waiting for the Invite link copied offline". Whole check `q: [mutant-full] exit=1`, 27 ok and 2 FAIL (round4/mutant-full.log). Then `git checkout -- src`: `git status --short src` is empty |
| green at head | `npm run build`, then `npm run check:hold-members` 3 times, one after another | build `exit=0` (round4/build.log). `q: [head-run1] exit=0`, `[head-run2] exit=0`, `[head-run3] exit=0`, 29 ok each (27 + 2), "check:hold-members: all passed" (round4/head-run1..3.log). The two cases alone first: `q: [head-new] exit=0` (round4/head-new.log) |
| nothing weakened | `git diff 599e2bc -- scripts/check-hold-members.ts` | round4/ASSERT-DIFF.txt: 56 lines added (53 non-blank), 0 removed (`git diff --numstat`: 56 0). `git diff --stat 599e2bc -- package.json src worker` is empty |
| neighbour | `npm run check:join-links` | `q: [join-links] exit=0` (round4/join-links.log) |
