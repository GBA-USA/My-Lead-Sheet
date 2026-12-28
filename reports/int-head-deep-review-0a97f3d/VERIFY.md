# Deep review: mls-int-20261113 at 0a97f3d2

VERDICT: FAIL

One P1. It is a missing way in, not a data or security fault. Nothing in the five PRs leaks data or breaks a permission
that this review could find.

Head reviewed: `0a97f3d26908ea727c9f483769ad73ba0fd55bce` (`origin/mls-int-20261113`), Dec 27 2026. Read-only: no
`src/`, `worker/` or `scripts/` file was changed.

## P0-P2 findings

| # | Severity | PR, commit | Where | Finding |
|---|---|---|---|---|
| 1 | P1 | #311, `0a97f3d2` | `src/gig-live.tsx:97`, `src/gig-plan.tsx:366`, `src/gig-view-screen.tsx:268,303`, `scripts/check-gig-mode-sync-fixes.ts:590` | A member who joins the band while a gig is live cannot reach "Ask to join tonight's lineup" by tapping. The ask works, but only on a page nothing links them to. |

There are no P0 findings and no P2 findings.

### Finding 1 in detail

The #311 brief's goal is that a band member who joins by invite mid-gig can get in. The ask (`LateAsk`) is drawn only on
the gig page, `#/gig/<band>/<gig>`. Every way to that page skips this member:

- The live strip watches only gigs whose lineup already includes the player (`src/gig-live.tsx:98`).
- The band's Gigs card says "You're not playing this one." and gives no button (`src/gig-plan.tsx:366`).
- A gig code opens that same Gigs section, not the gig page (`src/bands-sheet.tsx:180`).
- After joining, the band opens on Setlists, which has no gig link.
- Every `gigHref(` call in `src/` was listed. None serves a member who is off the lineup.

Browser proof, 390 px, real local Worker, gig live, Kit joins by invite and signs in:

- The strip was absent on My Songs, on the band page and its setlists, gigs, songs, chat and members sections, and on
  `#/setlists?band=`.
- A probe tapped each visible button and link on those screens, except ones named sign out, delete, leave, remove, report
  or block. Result: `REACHED: []`.
- Control: typing the gig page's address on the same phone does show the ask.

Limits of the probe: it did not go a second level down inside the Menu, Settings or an opened setlist, and the Bands list
gave it nothing to tap. Those are covered by reading the code only.

Why the PR's own check passes: case L1 opens the page with `member.go(PAGE)`, which sets the address directly.

Suggested fix: for a member who is off a live gig's lineup, show the ask, or a link to the gig page, on both the live
strip and the Gigs card. Add a check case that starts from the invite and gets there by taps alone. The Gigs section has
no link either (note 1 below), so a fix on the Gigs card alone would not be enough.

## P3 notes (do not affect the verdict)

1. #300: an admin cannot reach Plan a gig, or a later planned gig, by tapping, and band Songs has no link. The PR's brief
   ordered this ("Songs/Gigs stay unlinked at their addresses") and its check asserts it. The operator should know the effect.
2. #311: a player let in mid-gig is added to the gig row but not to the live state's lineup (`src/gig-live.tsx:259`,
   `src/gig-state.ts:278,286`, `src/stage-bar.tsx:364`). They cannot be handed the lead or made backup that night. Found by
   reading; the PR's report says it was not tested.
3. #311: `gigAsk` (`worker/room.ts:322`) sends the ask list again on a repeat ask that changed nothing. No rate limit was
   found for the route. Members only.
4. #311: the privacy list entry for gigs (`src/data-kinds.ts:257`) does not say that asks to join are kept. A leaver's ask
   is cleared on gigs not yet ended, but stays stored on ended ones (`worker/room-gig.ts:498-500`), where it is never shown.
5. #310: `check:account-delete` does password sign-ins but is not in `AUTH_FAMILY` (`scripts/verify.sh:6`), so it runs
   outside the auth lock.
6. #309: if the config or email script fails to load, the ordinary sign-in sheet hides Google and password with no reason
   shown. The reason and Try again appear only on the sign-in wall (`src/account.tsx:1154`).
7. #300: `scripts/check-ux-band-page.ts:315` is still named "badges the Chat tab", though the tab is gone.
8. #310: `scripts/check-windows-safe.ts` does not understand regex literals, so a quote inside one could hide code from it.

## What was audited

| PR | Commit | Main files |
|---|---|---|
| #294 band-creator-flag | `ac83f70c9e0bae3860e95852571821295e2ef73a` | `src/bands-model.ts`, `worker/room-members.ts`, `scripts/check-band-creator.ts` |
| #300 band-page-setlists | `021608d279a0504301551d6ba9fd9ac75ac0bd01` | `src/App.tsx`, `src/band-page.tsx`, `src/band-setlists.tsx`, `src/band-setlists.css`, `src/route.ts`, `src/shared-setlists.ts`, `scripts/check-band-page-setlists.ts`, and the existing checks it re-pinned |
| #309 email-auth-screens | `b310b30e78b81789c7ef5307926778b229fade38` | `src/account-email.tsx`, `src/account.tsx`, `src/account.css`, `src/data-kinds.ts`, `src/sign-in-methods.ts`, `scripts/verify.sh`, `scripts/check-email-screens.ts` |
| #310 ci-guard, account-delete | `564192392b64910eeea79fc97ac4a3e55c62696a` | `scripts/check-account-delete.ts`, `scripts/check-usage-limits.ts`, `scripts/check-windows-safe.ts`, `scripts/ci-shard.mjs`, `scripts/ci-check-seconds.json` |
| #311 gig-mode-sync-fixes | `0a97f3d26908ea727c9f483769ad73ba0fd55bce` | `src/App.tsx`, `src/gig-live.tsx`, `src/gig-live-model.ts`, `src/gig-view-screen.tsx`, `src/gig-view.tsx`, `src/links/attempt.ts`, `src/band-time.ts`, `src/stage-bar.tsx`, `worker/room.ts`, `worker/room-gig.ts`, `scripts/check-gig-mode-sync-fixes.ts` |

The `src/` and `worker/` diffs were read. So were the new check scripts, except `check-account-delete.ts`, which was only
searched. In #300's re-pinned checks, the assertion removals were read in four files, not all of them.

### 1. Security, sign-in, data isolation, hard-coded values

- Ask and let-in are decided in the Worker. Only an active band member can ask. Only the player leading or an admin can let
  someone in, and only someone who asked. Others see only their own ask.
- The creator flag comes from the band's own `created_by`, for rooms of kind band only (`worker/room-members.ts:102-114`).
- No email, web address or 32-character id was found in the added `src/` and `worker/` lines of the five PRs, and
  `check:portable` passed.

### 2. Regressions

Finding 1 and the notes above. One worry was ruled out: a follower briefly on two links applies each change once, because
`src/gig-state.ts` drops an id it has already seen.

### 3. Tests

- The L1 case above hides finding 1. No other weakened assertion was found in what was read.
- Assertion lines removed/added in `scripts/`: #294 0/87, #300 57/145, #309 0/141, #310 0/17, #311 0/84. The #300 removals
  that were read belonged to the retired tab row.

### 4. Layout

| Screens | 360 | 390 | 768 | 1024 | 1280 | How |
|---|---|---|---|---|---|---|
| Band page, 7 views, both looks (#300, and #294's Creator label) | ok | ok | ok | ok | ok | measured by `check:band-page-setlists` |
| Email sign-in, 10 screens, both looks (#309) | ok | ok | ok | ok | ok | measured by `check:email-screens`; a sample viewed at 390 and 1280 |
| Gig top bar (#311) | ok | ok | ok | ok | ok | measured by `check:gig-mode-sync-fixes`; a sample viewed at 360, 390 and 1280 |
| Late-ask page (#311) | ok | ok | ok | ok | ok | 0 px sideways overflow; viewed at 360, 768 and 1024 |

Band page screenshots were not viewed by eye, apart from the Gigs section at 390. #310 changes no screen. The A- and A+
buttons that float over a leader's lyrics come from `src/gig-corners.tsx`, which none of these PRs changed.

## Checks run at this head

| Check | Result |
|---|---|
| `npm run build` | exit 0 |
| `check:gig-mode-sync-fixes` | exit 0, 24 cases |
| `check:band-page-setlists` | exit 0, 36 ok lines |
| `check:email-screens` | exit 0, 19 cases |
| `check:account-delete` | exit 0, 5 ok lines |
| `check:band-creator`, `check:windows-safe`, `check:routes`, `check:portable` | each log ends in its pass line; exit codes were not captured |

Not run: the full `npm run verify`, which CLAUDE.md forbids on Windows. This review did not look at the CI Deep verify result
for this head.

Not known: whether the operator reviewed #309's 40 screenshots, which its brief made a gate before merge.

## Evidence checklist

| Objective | Proof |
|---|---|
| All 5 PR diffs audited | Commit hashes and file paths in "What was audited" |
| Single-pass P0-P2 list | Numbered table above: one P1, no P0, no P2 |
| Clear verdict | `VERDICT: FAIL` at the top |
