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

`tapFound` finds the element and calls `el.click()` in one `evaluate`, the same tap as `app.click`, the raw
`site.evaluate(...click())` lines and the e2e walker's `ui.press` (`src/test-driver.ts:543`, which is also `el.click()` plus a
wait for the hashchange). A missing or disabled control **throws** (`no <what> to tap at <hash>`); before, the raw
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

## Ok-line count, before vs after

Base = the base scripts (6c7bb13) in a scratch worktree, after = HEAD, both through `q`, one check at a time per runner.
Counts are `^ok ` and `^FAIL` lines, recounted from the logs. check:password prints a single `check:password passed: ...` line and no
`ok` lines, so its row is judged on exit code and that line. Logs: C:\Users\guard\cooks\runs\My-Lead-Sheet_bands-checks-nav-helpers_20261222-212703\tool-logs
(s0/s1) and C:\Users\guard\cooks\runs\My-Lead-Sheet_bands-checks-nav-helpers-s2_20261222-232236\tool-logs (s2).

TABLE_PENDING

## Bite proofs

BITES_PENDING

## CI Deep verify

UNPROVEN. CI Deep verify runs on a pushed branch, and this cook never pushes. There is no run link. Whoever pushes the branch must
run it and paste the link here.

## EVIDENCE

EVIDENCE_PENDING
