## HANDOFF
GOAL: Every existing check that taps a top tab, the header Back arrow, a band-page tab, or the band page's Invite / Show as QR / Reset link goes through one of two new helper files, so later Bands UI cooks change one helper instead of dozens of checks. Checks only; nothing a player sees changes.
DECIDED: Claude Duet, medium, checks only (batch bands-redesign-20261222, wave 1). Base origin/mls-int-20261113 (6c7bb13). Two new helpers do exactly what the checks do today: click `#tab-<name>`, click `.shell-header [aria-label="Back"]`, click the `.band-tabs` tab by its text. Each helper takes the smallest driver shape the checks share (`{ evaluate<T>(expression: string): Promise<T> }`), because the checks use three drivers (scripts/app-page.ts, raw site.evaluate, the e2e walker).
REJECTED: any change under src/, worker/ or functions/; changing what any check proves; converting layout measurements.
Ruled out: touching the `.tabs` fold signal in check-ux-layout-fix.ts and check-ux-collapse-everywhere.ts, tab box sizes in check-phone-layout.ts:323, chrome lists in check-learned.ts:209 and check-sheet-double-tap.ts:169, tablist cases in check-a11y-basics.ts, check-ux-band-status.ts:283, check-band-dead-ends.ts:176 (the UI cook that changes the layout owns those).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: fable-plan.md 5.1, 4, 6, 7 (Fable planning cook, Dec 22 2026); Terry go t2206s9784, Dec 22 2026 8:35 PM ET.
NEEDS TERRY: none.
Decisions locked (planning grill): checks only; helpers mirror today's clicks; a Back inside a sheet or page is left alone, only the header arrow is converted; left-alone layout checks stay as they are; CI Deep verify is the real gate (Fable plan Dec 22 2026; Terry t2206s9784).

---

# bands-checks-nav-helpers: report

Branch `cook/bands-checks-nav-helpers`, base `origin/mls-int-20261113` (6c7bb13). Never pushed. Windows laptop.
Two sessions: s0/s1 (Opus 5.5, killed at the 90 min cap) did the helpers, the conversions, `check:nav-helpers`, the base run and
most of the after run. s2 (this one, escalated retry) finished the after run, the bite proofs, the solo reruns and this report.

The `pstack:poteto-mode` skill the brief asks for could not be loaded: it is user-invoke only (`disable-model-invocation`), so
the Skill tool refuses it. Terry has to run `/pstack:poteto-mode` by hand if it matters.

## What changed

- **scripts/nav-shell.ts** (new): `Driver` (`{ evaluate<T>(expression): Promise<T>; idle?() }`), `SECTION_NAMES`
  (`songs: "My Songs"`, `setlists: "Setlists"`, `bands: "Bands"`), `openSection(page, name)`, `sectionSelected(name)` (JS
  expression), `sectionNames(page)`, `leaveScreen(page)`, `BACK_ARROW` (the header arrow as an expression, for the checks that tap
  with a real touch), and `tapFound`, the one tap they all share.
- **scripts/nav-band.ts** (new): `BAND_SECTION_NAMES` (`Songs, Chat, Gigs, Members`), `openBandSection(page, bandId | null, name)`,
  `bandSectionSelected(bandId | null, name)`, `bandSectionNames(page)`, `bandPageReady(bandId)`, `openBandInvite(page, "share" | "qr")`,
  `inviteShown()`, `resetBandLink(page, waitMs?)`, and the expressions `bandSectionTab`, `bandInviteButton`, `RESET_LINK_BUTTON`.
- **scripts/check-nav-helpers.ts** (new) and its one `check:nav-helpers` line in package.json.
- 39 converted checks under scripts/ (see `git diff --stat origin/mls-int-20261113...HEAD`). No src/, worker/ or functions/ file changed.

### How a helper taps

`tapFound` finds the element and calls `el.click()` in one `evaluate`, and only when the element passes `TAPPABLE`
(scripts/nav-shell.ts). That means it has a box (`getClientRects().length > 0`), it is not `visibility: hidden`, and it is neither
`disabled` nor `aria-disabled="true"`. That is the e2e walker's `ui.press` rule (`src/test-driver.ts` `isVisible` and `press`, also
`el.click()` plus a wait for the hashchange). It is also the gate that check-save-on-exit's `tap("Back", HEADER)` and
check-edit-cleanup's `clickLabel("Back")` had. At f4ad445 the helper checked only `!el || el.disabled`, so it clicked a control the
player could not see. The fix round restored the gate (see Fix round). A control that fails the rule **throws**
(`no <what> to tap at <hash>`); before, the raw
`document.querySelector(...).click()` lines threw a TypeError and the `?.click()` lines passed quietly. After the click it waits for
the hashchange the tap started (1 s cap), then `idle()` on the e2e walker or the same `settle()` `app.click` uses. So a raw-click
site now waits about 250 ms longer than it did, and it never waits less.

### What stayed as it was, on purpose

- **A Back inside a sheet or page** (text "Back"; the header arrow has no text, only `aria-label` and an `aria-hidden` icon):
  check-friends:226 (friends share view), check-password:403 (account sheet Forgot your login?), check-search:290, check-band-move,
  check-band-settings:126, check-bands, check-account-signout-handles:198, check-join-links, check-shared-setlists, check-tab-retire,
  check-ux-band-page, check-setlist-code. check-friends and check-password have no top-tab, header-arrow or band-tab tap at all,
  so they have no diff; they are classified here and run in the after table.
- **Real touches stay real touches.** check-metronome-start taps the arrow with its own touch and takes the element from
  `BACK_ARROW`; check-hold-members taps Invite and Show as QR with its touch through `bandInviteButton`; check-removed-member-code
  taps Reset link with its touch through `RESET_LINK_BUTTON`. check-routes reads `BACK_ARROW` to find the arrow's state.
- **Layout and tablist reads** the brief rules out: the `.tabs` fold signal in ux-layout-fix and ux-collapse-everywhere, the
  a11y-basics tablist DOM cases (only its band-tab click goes through `openBandSection`), ux-theme-sweep 361-362,
  removed-member-code:285 (a `box()` measurement on `pageButton(WORDS.resetLink)`), import-setlist 1159/1179/1255 (reads).
- **ux-theme-sweep** keeps its sweep table; its `tap:` and `opened:` entries now take `bandSectionTab`, `bandSectionSelected`,
  `bandInviteButton("qr")` and `inviteShown()`.

## Rule flips (an assert that reads differently now)

None of these drops a case or loosens one. Each compares the same values as before.

1. check-setlist-code: the top tabs went from `app.texts(".tabs [role=tab]")` against `["My Songs","Setlists","Bands"]` to
   `sectionNames(site)` against `Object.values(SECTION_NAMES)`, as the brief asked. Same list, same order.
2. check-setlist-code, check-band-library, check-bands: the band tab names went from `app.texts(".band-tabs [role=tab]")` against the
   literal `["Songs","Chat","Gigs","Members"]` to `bandSectionNames(site)` against `BAND_SECTION_NAMES` (same literal).
   check-tab-retire keeps its literal and reads it through `bandSectionNames(s)`.
3. check-a11y-basics and check-ux-theme-sweep: the band tab is now found by its **first text node equal to the name**
   (`bandSectionTab`), not by `textContent.startsWith(name)` / `textContent.includes(name)`. That is stricter, and it ignores
   the Chat tab's unread badge. ux-theme-sweep's `opened` changed the same way: the selected tab's first text node equals the
   label, where before any selected tab whose text included it passed.
4. check-ux-collapse-everywhere, check-ux-layout-fix, check-a11y-basics: `assert.ok(tapped, "a <name> button to tap")` is now the
   helper's throw `no <name> tab on <band page> to tap` (a11y-basics keeps its own assert too). Same case, different words.
5. check-member-confirms: an `until` that found an **enabled** Reset link and clicked it, retried for 10 s, is now
   `resetBandLink(site, 10000)`, which does exactly that.
6. Every helper tap (fix round): a control with no box, with `visibility: hidden` or with `aria-disabled="true"` now throws
   instead of being clicked. For check-e2e-walks (`ui.press`), check-save-on-exit:218 and check-edit-cleanup:421 this puts back
   the visibility gate their old taps had, which f4ad445 had dropped without listing it here. For the converted raw
   `?.click()` and `app.click` sites it is stricter than before. ux-theme-sweep's band-tab `tap` (verify P3) also gets back the
   `disabled` filter its old `button(label, ...)` had.
7. check-setlist-code (fix round 2, commit da51b1f): `topTab` went from `openSection(site, name)` alone to scrolling
   `#sheet-scroll` to the top, sending a scroll event, and waiting until `#tab-<name>` has a box and is not
   `visibility: hidden`, before the same `openSection(site, name)`. No assert changed. Landing a setlist code marks the
   Shared with me row and `scrollIntoView` folds the list chrome, which hides the top tabs, and `openSection` refuses a tab
   with no box. Base clicked a tab hidden by the folded chrome, a click no player could make, so this is stricter than base.
8. check-guest:654 and :800 (fix round 2, commit da51b1f): a new
   `waitFor(... "Get ready" && !b.disabled)` now runs before `tap("Get ready")`, because the gig view can still be Loading
   after it mounts. The tap and every assert after it are unchanged, and nothing is skipped or given a wider timeout.

## Ok-line count, before vs after

Base = the base scripts (6c7bb13) in a scratch worktree, after = HEAD, both through `q`, one check at a time per runner.
Counts are `^ok ` and `^FAIL` lines, recounted from the logs. check:password prints a single `check:password passed: ...` line and no
`ok` lines, so its row is judged on exit code and that line. Logs: C:\Users\guard\cooks\runs\My-Lead-Sheet_bands-checks-nav-helpers_20261222-212703\tool-logs
(s0/s1) and C:\Users\guard\cooks\runs\My-Lead-Sheet_bands-checks-nav-helpers-s2_20261222-232236\tool-logs (s2).

| Check | Base ok/FAIL | After ok/FAIL | Same ok count | Base log | After log |
|---|---|---|---|---|---|
| nav-helpers | - | 9/0 | - |  | 20261223-002507-29637-solo-nav-helpers.log |
| account-signout-handles | 13/1 | 13/1 | yes | 20261222-213258-17122-base-account-signout-handles.log | 20261223-003037-30741-s2-account-signout-handles.log |
| join-links | 14/0 | 14/0 | yes | 20261222-213437-17186-base-join-links.log | 20261222-225051-21733-after-join-links.log |
| ux-preview-entry | 3/0 | 3/0 | yes | 20261222-213623-17265-base-ux-preview-entry.log | 20261222-225216-21883-after-ux-preview-entry.log |
| routes | 38/0 | 38/0 | yes | 20261222-213733-17311-base-routes.log | 20261222-225317-21967-after-routes.log |
| tab-retire | 12/0 | 12/0 | yes | 20261222-213843-17365-base-tab-retire.log | 20261222-225411-22049-after-tab-retire.log |
| ux-plan-gig-route | 13/0 | 13/0 | yes | 20261222-213957-17433-base-ux-plan-gig-route.log | 20261222-225524-22154-after-ux-plan-gig-route.log |
| setlist-code | 11/0 | 11/0 | yes | 20261222-214056-17484-base-setlist-code.log | 20261222-225635-22248-after-setlist-code.log |
| chord-edit | 25/0 | 25/0 | yes | 20261222-214217-17542-base-chord-edit.log | 20261222-225756-22341-after-chord-edit.log |
| lyric-edit | 27/0 | 27/0 | yes | 20261222-214405-17605-base-lyric-edit.log | 20261223-001511-29028-solo-lyric-edit.log |
| edit-cleanup | 9/0 | 9/0 | yes | 20261222-215110-17761-base-edit-cleanup.log | 20261223-002112-29384-solo-edit-cleanup.log |
| save-on-exit | 47/0 | 47/0 | yes | 20261222-215134-17807-base-save-on-exit.log | 20261222-230910-22699-after-save-on-exit.log |
| metronome-start | 24/0 | 24/0 | yes | 20261222-215615-17876-base-metronome-start.log | 20261222-231504-22829-after-metronome-start.log |
| band-move | 7/0 | 7/0 | yes | 20261222-215956-17918-base-band-move.log | 20261222-232001-22871-after-band-move.log |
| band-settings | 6/0 | 6/0 | yes | 20261222-220035-17960-base-band-settings.log | 20261222-232112-22957-after-band-settings.log |
| bands | 12/0 | 12/0 | yes | 20261222-220107-18002-base-bands.log | 20261222-232216-23043-after-bands.log |
| friends | 15/0 | 15/0 | yes | 20261222-220223-18044-base-friends.log | 20261222-232353-23123-after-friends.log |
| search | 14/0 | 14/0 | yes | 20261222-220258-18086-base-search.log | 20261223-002136-29426-solo-search.log |
| a11y-basics | 9/0 | 9/0 | yes | 20261222-220340-18128-base-a11y-basics.log | 20261222-232546-23314-after-a11y-basics.log |
| band-library | 14/0 | 14/0 | yes | 20261222-220419-18170-base-band-library.log | 20261222-232642-23385-after-band-library.log |
| band-song-dupes | 15/0 | 15/0 | yes | 20261222-220452-18212-base-band-song-dupes.log | 20261222-232724-23503-after-band-song-dupes.log |
| chat | 17/0 | 17/0 | yes | 20261222-220526-18254-base-chat.log | 20261222-232805-23587-after-chat.log |
| chordpro-phone | 18/0 | 18/0 | yes | 20261222-220621-18296-base-chordpro-phone.log | 20261223-002220-29468-solo-chordpro-phone.log |
| e2e-walks | 22/0 | 22/0 | yes | 20261222-220725-18339-base-e2e-walks.log | 20261222-233014-24583-after-e2e-walks.log |
| gig-date-display | 16/0 | 16/0 | yes | 20261222-220843-18381-base-gig-date-display.log | 20261222-233201-24714-after-gig-date-display.log |
| gig-plan-record | 18/0 | 18/0 | yes | 20261222-220922-18423-base-gig-plan-record.log | 20261222-233257-24812-after-gig-plan-record.log |
| gig-plan | 12/0 | 12/0 | yes | 20261222-221110-18467-base-gig-plan.log | 20261222-233516-25783-after-gig-plan.log |
| gig-songs | 8/0 | 8/0 | yes | 20261222-221150-18509-base-gig-songs.log | 20261222-233621-25869-after-gig-songs.log |
| guest-pass-revoke | 8/0 | 8/0 | yes | 20261222-221236-18551-base-guest-pass-revoke.log | 20261222-233728-25980-after-guest-pass-revoke.log |
| guest-week | 11/0 | 11/0 | yes | 20261222-221316-18593-base-guest-week.log | 20261222-233819-26206-after-guest-week.log |
| guest | 26/7 | 26/7 | yes | 20261222-221405-18635-base-guest.log | 20261223-002704-30692-s2-guest.log |
| import-setlist | 34/0 | 34/0 | yes | 20261222-221736-18679-base-import-setlist.log | 20261222-234419-26735-after-import-setlist.log |
| removed-member-code | 8/0 | 8/0 | yes | 20261222-222251-18723-base-removed-member-code.log | 20261223-002321-29511-solo-removed-member-code.log |
| security-headers | 7/0 | 7/0 | yes | 20261222-222344-18765-base-security-headers.log | 20261222-235039-27015-after-security-headers.log |
| shared-setlists | 14/0 | 14/0 | yes | 20261222-222410-18807-base-shared-setlists.log | 20261222-235136-27067-after-shared-setlists.log |
| ux-band-page | 21/0 | 21/0 | yes | 20261222-222539-18849-base-ux-band-page.log | 20261222-235315-27167-after-ux-band-page.log |
| ux-collapse-everywhere | 6/0 | 6/0 | yes | 20261222-222645-18891-base-ux-collapse-everywhere.log | 20261222-235435-27267-after-ux-collapse-everywhere.log |
| ux-layout-fix | 11/0 | 11/0 | yes | 20261222-222944-18933-base-ux-layout-fix.log | 20261222-235750-27383-after-ux-layout-fix.log |
| ux-theme-sweep | 10/0 | 10/0 | yes | 20261222-223145-18975-base-ux-theme-sweep.log | 20261223-000010-27543-after-ux-theme-sweep.log |
| hold-members | 29/0 | 29/0 | yes | 20261222-223514-19017-base-hold-members.log | 20261223-000406-27713-after-hold-members.log |
| member-confirms | 6/0 | 6/0 | yes | 20261222-223743-19059-base-member-confirms.log | 20261223-000641-27896-after-member-confirms.log |
| password | 0/0 | 0/0 | yes | 20261222-223914-19101-base-password.log | 20261223-003148-30785-s2-password.log |

**Every converted check has the same ok count as base**, except check:guest, which is red at base on this laptop (see below).
"After" is the latest HEAD run of each check: the s1 runner's row where that run was clean, or an s2 run alone (`solo-*`, `s2-*`) where s1's
row went red. Before s2 reruns, lyric-edit (26/1, L13), edit-cleanup (8/1, R5), search (13/1), chordpro-phone (17/1) and
removed-member-code (7/1) were red in s1's after run. Back then that runner, the bite-proof runner and the salvage verify were all running Workers
and Chrome at once, and a different case failed each time (lyric-edit went red on L4 in the salvage verify and on L13 in the runner). Each
one, run alone in s2 on a quiet box, matched its base count exactly with 0 FAIL. A red caused by the change would not clear on a quiet
rerun. edit-cleanup R5 is check:one-copy, which had read another check's live `worker/.wrangler/tmp` bundle (one-copy alone: 42 ok, 0 FAIL).

chordpro-phone's s1 red is worth naming: `no Songs tab on .band-page to tap at #/band/...?s=members`. While a band page loads, it draws
`.band-page[data-view=band]` with no tabs (`src/band-page.tsx:625`). The check waits for that and taps at once. The base
`app.click("Songs")` taps in the same instant and would throw `a Songs button to tap`, so this race was there before the change. The helper keeps
the exact one-try tap the brief asks for. A later cook could have the check wait for `bandPageReady` first.

**s2 alone, the checks red at base or flock-family** (logs in C:/Users/guard/cooks/runs/My-Lead-Sheet_bands-checks-nav-helpers-s2_20261222-232236/tool-logs):
- check:guest: exit 1, 26 ok / 7 FAIL, the **same 7 FAIL lines as base** (all "Get ready" to tap / tonight's charts). It is red at base
  on this laptop, the change does not touch it, and check:guest's taps (`openBandSection(..., "Gigs")`) passed. Goal item 1 is **not met** for it.
  Update at da51b1f (fix round 2): check:guest now waits for an enabled Get ready button before tapping it, and CI Deep verify
  run 51315650906 at da51b1f8 passed check:guest (exit 0, 222 s), so goal item 1 is met for it at this head.
  s1's after row was 27/6, one fewer flaky FAIL than base. (20261223-002704-30692-s2-guest.log)
- check:account-signout-handles: exit 1, 13 ok / 1 FAIL, the same `prefill ... TypeError: Cannot read properties of undefined (reading
  'control')` as base. It is red at base, and goal item 1 is **not met** for it. (20261223-003037-30741-s2-account-signout-handles.log)
- check:password: exit 0, `check:password passed: ...`, run alone (this Windows box has no `flock`, so nothing else was running).
  Base was also exit 0. (20261223-003148-30785-s2-password.log)
- check:one-copy (not briefed, but check:edit-cleanup R5 runs it): exit 0, 42 ok. (20261223-002540-29679-solo-one-copy.log)



## Bite proofs

Each helper's one `tapFound(...)` call was swapped for a no-op (`(async () => {})`) in a scratch worktree of HEAD
(`%TEMP%\mls-nav-bite`, restored and clean after each, script `%TEMP%\mls-nav-run\bites.sh`). Then every converted check that
imports that helper was run. The brief asks for three bites; a fourth (`openBandInvite` + `resetBandLink`) was added. Logs are in the
s0/s1 tool-logs folder.

**Red lists.** `openSection`: account-signout-handles, e2e-walks, join-links, setlist-code, ux-preview-entry (5 of 5).
`leaveScreen`: chat, chord-edit, e2e-walks, edit-cleanup, gig-plan, lyric-edit, routes, save-on-exit (8 of 8).
`openBandSection`: a11y-basics, band-library, band-song-dupes, chordpro-phone, e2e-walks, gig-date-display, gig-plan,
guest-pass-revoke, guest-week, guest, import-setlist, search, setlist-code, ux-band-page, ux-collapse-everywhere, ux-layout-fix,
ux-plan-gig-route (17 of 21). invite: band-move, member-confirms, removed-member-code, security-headers, bands (5 of 5).
account-signout-handles and guest are red at base too (1 and 7 FAILs). Under the bite they gain new FAILs: account-signout-handles
goes 1 to 5 ("no way back asks ... timed out"), and guest gets "the pass screen says plainly that a screenshot can't be stopped: timed
out waiting for tonight's gig card", which base never fails.

**Green under a bite, examined by hand.**
- a11y-basics under `openSection`: expected. Its local `openSection` is a band-tab function built on `openBandSection`, and it
  went red under that bite.
- band-settings, bands, chat, shared-setlists under `openBandSection`: each one's band-tab tap is a **Members** tap on a band page
  that was just opened. A band page opens on its last section, else Members (`src/route.ts` `sectionOf`), so the tap lands where
  the page already is. The old `app.click("Members", ...)` was just as redundant; a no-op tap shows it. bands still goes red
  under the invite bite, and check:nav-helpers proves `openBandSection` lands on all four sections from other sections.
  (Proposed EDGE-CASES row EC-NEW-1.)

**Green in all three required bites, by design** (they import no tapping helper the three bites touch):
- gig-plan-record, gig-songs, tab-retire, ux-plan-gig-route (reads only): they read `bandSectionSelected` / `sectionSelected` /
  `bandSectionNames` expressions. ux-plan-gig-route also taps through `openBandSection` and went red under that bite.
- ux-theme-sweep: its sweep table takes `bandSectionTab`, `bandSectionSelected`, `bandInviteButton("qr")` and `inviteShown()` as
  expressions and taps through its own sweep driver, so a no-op `tapFound` does not reach it.
- metronome-start (`BACK_ARROW`), hold-members (`bandInviteButton`), removed-member-code (`RESET_LINK_BUTTON`): real touches,
  kept on purpose. They take only the element from the helper; removed-member-code went red under the invite bite.
- band-move, member-confirms, security-headers: they use only `openBandInvite` / `resetBandLink` / `inviteShown`, and all
  went red under the invite bite.
- friends, password: no conversion. Their only "Back" taps are sheet Backs (see above).

### `openSection` made a no-op

| Check | Exit | ok/FAIL | Red? | First FAIL | Log |
|---|---|---|---|---|---|
| a11y-basics | 0 | 9/0 | green |  | 20261222-225152-21812-bite-openSection-a11y-basics.log |
| account-signout-handles | 1 | 9/5 | RED | FAIL no way back asks: a Preview account with no way to sign back in asks before Sign out and Sign out everywhere; Keep keeps it: timed out  | 20261222-225303-21925-bite-openSection-account-signout-handles.log |
| e2e-walks | 1 | 12/10 | RED | FAIL walk 2 song @ Fold 7 folded 344x882: the My Songs tab opens the list | 20261222-225453-22103-bite-openSection-e2e-walks.log |
| join-links | 1 | 12/2 | RED | FAIL Copy link puts the server's link on the clipboard on the Invite page and every Share link page: timed out waiting for the built-in Wors | 20261222-225603-22200-bite-openSection-join-links.log |
| setlist-code | 1 | 7/4 | RED | FAIL opening a band shows Songs, Setlists, Chat, Gigs and Members, and band songs are not added to My Songs: timed out waiting for Setlists  | 20261222-225755-22315-bite-openSection-setlist-code.log |
| ux-preview-entry | 1 | 1/2 | RED | FAIL when PREVIEW_OPEN_ACCESS is 1, a signed-out phone that opens Band is signed in with no login screen and can use Band: timed out waiting | 20261222-230008-22430-bite-openSection-ux-preview-entry.log |

### `leaveScreen` made a no-op

| Check | Exit | ok/FAIL | Red? | First FAIL | Log |
|---|---|---|---|---|---|
| chat | 1 | 15/0 | RED |  | 20261222-230220-22479-bite-leaveScreen-chat.log |
| chord-edit | 1 | 24/1 | RED | FAIL C10 saved, Original untouched: timed out waiting for save prompt at http://127.0.0.1:51348/?n=42#/song/931 | 20261222-230428-22523-bite-leaveScreen-chord-edit.log |
| e2e-walks | 1 | 18/4 | RED | FAIL walk 4 live @ Fold 7 folded 344x882: ending Live returns to Setlists | 20261222-230641-22567-bite-leaveScreen-e2e-walks.log |
| edit-cleanup | 1 | 6/4 | RED | FAIL setup: timed out waiting for the save question at http://127.0.0.1:58470/#/song/8801 | 20261222-230832-22655-bite-leaveScreen-edit-cleanup.log |
| gig-plan | 1 | 11/1 | RED | FAIL a lineup phone downloads the pack, goes offline and opens every song: timed out waiting for back on the gig view at http://localhost:54 | 20261222-230917-22743-bite-leaveScreen-gig-plan.log |
| lyric-edit | 1 | 21/6 | RED | FAIL L4 every way to end: Back button: input or Done still up ({"count":1,"focused":true,"value":"Paper boats on a four silver tide","start" | 20261222-231041-22787-bite-leaveScreen-lyric-edit.log |
| routes | 1 | 37/1 | RED | FAIL 9b. #/setlists/nope/ opened fresh (a reload, signed in) is the same missing page, and the header's Back opens Setlists | 20261222-232016-22915-bite-leaveScreen-routes.log |
| save-on-exit | 1 | 15/32 | RED | FAIL X2 Back asks once: the list shows with one question naming the song and exactly Save and Don't save; an untouched or undone song asks n | 20261222-232211-23001-bite-leaveScreen-save-on-exit.log |

### `openBandSection` made a no-op

| Check | Exit | ok/FAIL | Red? | First FAIL | Log |
|---|---|---|---|---|---|
| a11y-basics | 1 | 8/1 | RED | FAIL band tabs DOM: every [role=tab] is a button the tablist holds directly, nothing interactive inside a tab, exactly one aria-selected=tru | 20261222-232542-23270-bite-openBandSection-a11y-basics.log |
| band-library | 1 | 9/0 | RED |  | 20261222-232643-23409-bite-openBandSection-band-library.log |
| band-settings | 0 | 6/0 | green |  | 20261222-232714-23461-bite-openBandSection-band-settings.log |
| band-song-dupes | 1 | 10/0 | RED |  | 20261222-232752-23545-bite-openBandSection-band-song-dupes.log |
| bands | 0 | 12/0 | green |  | 20261222-232818-23631-bite-openBandSection-bands.log |
| chat | 0 | 17/0 | green |  | 20261222-232946-24182-bite-openBandSection-chat.log |
| chordpro-phone | 1 | 17/1 | RED | FAIL P11: share to a band, send to a friend, and mint a copy code each send { chordpro }: a + Add songs button to tap | 20261222-233106-24650-bite-openBandSection-chordpro-phone.log |
| e2e-walks | 1 | 20/2 | RED | FAIL walk 5 band @ Fold 7 folded 344x882: the band page is on songs | 20261222-233211-24758-bite-openBandSection-e2e-walks.log |
| gig-date-display | 1 | 15/1 | RED | FAIL an existing past gig still opens and edits: Edit songs on its card saves a new order: timed out waiting for the passed gig's card in Gi | 20261222-233340-24867-bite-openBandSection-gig-date-display.log |
| gig-plan | 1 | 6/6 | RED | FAIL an admin or the leader plans a gig from a band setlist and the card is pinned in the band chat: a Plan a gig button to tap | 20261222-233436-25248-bite-openBandSection-gig-plan.log |
| guest-pass-revoke | 1 | 2/6 | RED | FAIL "end line date" in app: passes ending today, tomorrow and in 7 days each show a calendar date: timed out waiting for tonight's gig card | 20261222-233547-25827-bite-openBandSection-guest-pass-revoke.log |
| guest-week | 1 | 10/1 | RED | FAIL panel: no picker, the 7-day line on one line at 360 px, each row Not accepted yet or Accepted with a dated end, every control 44 px, at | 20261222-233706-25927-bite-openBandSection-guest-week.log |
| guest | 1 | 26/7 | RED | FAIL the pass screen says plainly that a screenshot can't be stopped: timed out waiting for tonight's gig card at http://localhost:57101/?b= | 20261222-233816-26164-bite-openBandSection-guest.log |
| import-setlist | 1 | 4/30 | RED | FAIL no setlists shows only Create: timed out waiting for the Gigs section at http://localhost:51633/#/band/band_YCBHVUk8kP6CEu670U6sjw?s=me | 20261222-234303-26677-bite-openBandSection-import-setlist.log |
| search | 1 | 1/0 | RED |  | 20261222-234800-26813-bite-openBandSection-search.log |
| setlist-code | 1 | 10/1 | RED | FAIL opening a band shows Songs, Setlists, Chat, Gigs and Members, and band songs are not added to My Songs: timed out waiting for the band' | 20261222-234840-26863-bite-openBandSection-setlist-code.log |
| shared-setlists | 0 | 14/0 | green |  | 20261222-234946-26963-bite-openBandSection-shared-setlists.log |
| ux-band-page | 1 | 12/9 | RED | FAIL Band songs stay here shows and Add songs opens the My Songs picker: timed out waiting for the Songs section at http://localhost:51740/# | 20261222-235147-27111-bite-openBandSection-ux-band-page.log |
| ux-collapse-everywhere | 1 | 2/4 | RED | FAIL a band song sheet folds its top on scroll down and unfolds on scroll up or a bar tap, like My songs: timed out waiting for the Songs se | 20261222-235415-27221-bite-openBandSection-ux-collapse-everywhere.log |
| ux-layout-fix | 1 | 9/2 | RED | FAIL the last item on every main page is fully visible or reachable by scrolling, including with a realistic iPhone safe-area-inset-bottom,  | 20261222-235602-27325-bite-openBandSection-ux-layout-fix.log |
| ux-plan-gig-route | 1 | 8/5 | RED | FAIL Plan gig opens at its route from the next-gig card and from a setlist row with that setlist named: timed out waiting for the Gigs secti | 20261222-235805-27431-bite-openBandSection-ux-plan-gig-route.log |

### `invite` made a no-op

| Check | Exit | ok/FAIL | Red? | First FAIL | Log |
|---|---|---|---|---|---|
| band-move | 1 | 5/0 | RED |  | 20261222-235942-27497-bite-invite-band-move.log |
| member-confirms | 1 | 5/1 | RED | FAIL remove sentence: timed out waiting for Show as QR at http://localhost:53808/#/band/band_FgV_Q9UDNeHIYs51wsG0Sw?s=members | 20261223-000035-27591-bite-invite-member-confirms.log |
| removed-member-code | 1 | 4/4 | RED | FAIL reset asks: timed out waiting for Show as QR with Reset link at http://localhost:58835/#/band/band_AWLspVZTlt6A0Buc1y2KKw?s=members | 20261223-000234-27655-bite-invite-removed-member-code.log |
| security-headers | 1 | 6/1 | RED | FAIL share link (/c/...) and the QR landing page keep working with the headers: timed out waiting for the QR code at http://localhost:49540/ | 20261223-000410-27757-bite-invite-security-headers.log |
| bands | 1 | 8/0 | RED |  | 20261223-000503-27813-bite-invite-bands.log |



## CI Deep verify

PASS at f4ad445. The branch was pushed after this cook. Run https://github.com/GBA-USA/My-Lead-Sheet/actions/runs/51264780286
(workflow "Deep verify", 192 checks green; `gh run view 51264780286` reads conclusion `success`, headSha
f4ad445e1ef998856a7567f16a44a262edee74cc, checked in the fix round, Dec 23 2026). The fix-round commit has not been through CI yet.
Update at the head da51b1f8 (Dec 23 2026): CI Deep verify run https://github.com/GBA-USA/My-Lead-Sheet/actions/runs/51315650906
(attempt 2) is `success` at da51b1f853a3173ae4fc4295b8812367f9a8658c. check:setlist-code exit 0 (33 s), check:guest exit 0 (222 s),
check:nav-helpers exit 0 (10 s); shard 7's check:links passed on the re-run of that shard. The deploy build passed too.
The merge gate runs it.

## Fix round (PR #296 laptop verify FAIL at f4ad445, Dec 23 2026)

Goal: a helper tap refuses a control the player cannot see, as the converted checks' old taps did, and the EVIDENCE row for
the full set cites the CI run. Fix-round logs: `C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-bands-checks-nav-helpers-fix_20261223-030841/tool-logs/`
(file names below are in that folder).

- **P0 `tapOnce` dropped the visibility gate: FIXED** in commit 21fb197. The repro came first. Four new check:nav-helpers cases
  cover a header Back arrow with `display: none`, `#tab-setlists` with `visibility: hidden`, a `.band-tabs` bar with
  `display: none`, and a band tab with `aria-disabled="true"`. Each case injects the hide, expects the helper to throw, checks that
  the hash did not move, and then removes the hide. All four went `FAIL ... Missing expected rejection` on the f4ad445 helper (exit 1,
  `20261223-031032-33328-nav-helpers-before-fix.log`). The fix is one rule, `TAPPABLE` in scripts/nav-shell.ts, which `tapOnce`
  applies before it clicks. It is the walker's `isVisible` plus `press`'s disabled test. After the fix all 13 cases are ok (exit 0,
  `20261223-031301-33389-nav-helpers-after-fix.log`). Rule flip 6 and "How a helper taps" now say this. Clean reruns are below.
  On a clean tree with the fix, `npm run build` exited 0 (`20261223-031214-33360-build.log`), and check:e2e-walks, check:save-on-exit
  and check:edit-cleanup each exited 0 (`-031342-33419-clean-e2e-walks`, `-031517-33456-clean-save-on-exit`,
  `-032031-33536-clean-edit-cleanup`). I reran the reviewer's two `src/base.css` mutants against the fixed scripts (the file was
  restored after, by `git checkout`). Base and fixed now agree on both, with the same FAIL case names (sorted names hashed the same)
  and the same counts:

  | Mutant, check | Base script (reviewer) | f4ad445 script (reviewer) | Fixed script (this round) | Fixed log |
  |---|---|---|---|---|
  | Back hidden, e2e-walks | exit 1, 4 FAIL / 18 ok | exit 0 | exit 1, 4 FAIL / 18 ok (`no header Back arrow`, walks 4 and 5, both sizes) | `20261223-032119-33577-mut-back-fixed-e2e-walks.log` |
  | Back hidden, save-on-exit | exit 1, 33 FAIL / 14 ok | exit 0 | exit 1, 33 FAIL / 14 ok | `20261223-032303-33608-mut-back-fixed-save-on-exit.log` |
  | Back hidden, edit-cleanup | exit 1, 4 FAIL / 6 ok (setup, N1, N2, N4) | exit 0 | exit 1, 4 FAIL / 6 ok (setup, N1, N2, N4) | `20261223-032617-33639-mut-back-fixed-edit-cleanup.log` |
  | Tabs hidden, e2e-walks | exit 1, 10 FAIL / 12 ok | exit 1, 4 FAIL / 18 ok (walk 2 passed) | exit 1, 10 FAIL / 12 ok (walk 2 `no #tab-songs to tap`, both sizes) | `20261223-032642-33671-mut-tabs-fixed-e2e-walks.log` |

  Make it impossible: this is fixed in structure. Every helper tap goes through `tapFound`, so `TAPPABLE` is the one rule, held in
  one place, and no helper can click without it. The four new check:nav-helpers cases pin it (FIX-PROOF.txt: they fail at f4ad445
  and pass now).
- **P2 EVIDENCE "full set green" UNPROVEN: FIXED** in commit 21fb197. The row now links
  https://github.com/GBA-USA/My-Lead-Sheet/actions/runs/51264780286 and reads PASS. `gh run view` confirmed workflow "Deep verify",
  conclusion `success` and headSha f4ad445e1ef998856a7567f16a44a262edee74cc. The CI Deep verify section says the same.

The P3 nits are not in this round's list and were left alone. The one exception is the ux-theme-sweep band-tab `disabled`
filter, which the shared rule now restores (Rule flip 6).

## Fix round 2 (PR #296 CI red on 23b4be6f, fixed in da51b1f, Dec 23 2026)

Deep verify runs 51287743660 and 51300355767 on 23b4be6f failed check:setlist-code (`no #tab-setlists to tap` /
`no #tab-songs to tap` at `#/setlists?band=...&setlist=...`) and check:guest (`a button starting "Get ready" to tap`).
A Grok Build cloud agent fixed both in commit da51b1f:

- **check-setlist-code:184-199:** `topTab` now scrolls `#sheet-scroll` to the top, sends a scroll event and waits until
  `#tab-<name>` has a box before `openSection`, the way a player scrolls back up before tapping a top tab (Rule flip 7).
- **check-guest:654 and :800:** a new wait for an enabled Get ready button before `tap("Get ready")` (Rule flip 8).

Proof at da51b1f8: CI Deep verify run 51315650906 (attempt 2), conclusion `success`: check:setlist-code exit 0 (33 s,
https://github.com/GBA-USA/My-Lead-Sheet/actions/runs/51315650906/job/158552378881), check:guest exit 0 (222 s,
https://github.com/GBA-USA/My-Lead-Sheet/actions/runs/51315650906/job/158552378488), check:nav-helpers exit 0 (10 s,
https://github.com/GBA-USA/My-Lead-Sheet/actions/runs/51315650906/job/158552378987). The cloud agent also reported
`npm run check:setlist-code`, `npm run check:guest` and `npm run check:nav-helpers` passing locally. The two changed checks
are written up under Rule flips 7 and 8, and FIX-PROOF.txt now carries the exit codes and log paths for both fix rounds.
The deep-tier review of da51b1f8 (Claude Opus in Antigravity, Dec 23 2026 9:20 AM ET) found no product, test-logic or
weakened-check problem; its two P2 findings were paperwork, fixed by the CoS in this paperwork update.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| helpers land where they say | check:nav-helpers green x3 in s2 (exit 0, 9 ok / 0 FAIL each), plus once in s1 | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_bands-checks-nav-helpers-s2_20261222-232236/tool-logs/20261223-002413-29553-solo-nav-helpers.log, -002440-29595-, -002507-29637- |
| no check lost a case | ok-line table above: 40 of 41 converted or classified checks have the same ok count as base. check:guest (red at base, the same 7 FAIL lines, 26 ok both in s2 and at base) and check:password (judged on exit 0 and its passed line) are the exceptions. No assert removed (Rule flips list every changed one) | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_bands-checks-nav-helpers_20261222-212703/tool-logs/*-base-*.log, *-after-*.log; C:/Users/guard/cooks/runs/My-Lead-Sheet_bands-checks-nav-helpers-s2_20261222-232236/tool-logs/*-solo-*.log, *-s2-*.log |
| helpers are really used | three bite proofs (plus an invite bite): openSection 5/5 red, leaveScreen 8/8 red, openBandSection 17/21 red; the 4 greens are Members taps on a page already on Members (explained); green-in-all-three checks explained by hand | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_bands-checks-nav-helpers_20261222-212703/tool-logs/*-bite-*.log; %TEMP%/mls-nav-run/bite-*.tsv |
| product untouched | `git diff --name-only origin/mls-int-20261113...HEAD`: scripts/ (42 files: 39 converted checks, nav-shell.ts, nav-band.ts, check-nav-helpers.ts), package.json (one `check:nav-helpers` line), and this report folder only | PASS | git (command in this report) |
| a tap refuses what the player cannot see (fix round) | check:nav-helpers: the 4 new cases FAIL at f4ad445 (exit 1), and all 13 ok after (exit 0). Under both base.css mutants the fixed e2e-walks, save-on-exit and edit-cleanup match the base scripts' FAIL sets and counts. Clean reruns of the three exit 0, and the build exits 0 | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-bands-checks-nav-helpers-fix_20261223-030841/tool-logs/20261223-031032-33328-nav-helpers-before-fix.log, -031301-33389-nav-helpers-after-fix.log, *-clean-*.log, *-mut-*-fixed-*.log |
| full set green | CI Deep verify at the head da51b1f8: conclusion `success` (run 51315650906, attempt 2; check:setlist-code exit 0, check:guest exit 0, check:nav-helpers exit 0). The earlier run 51264780286 was at f4ad445 | PASS | https://github.com/GBA-USA/My-Lead-Sheet/actions/runs/51315650906 |

