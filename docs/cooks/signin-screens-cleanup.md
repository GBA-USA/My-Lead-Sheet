/pstack:poteto-mode

## HANDOFF
GOAL: The app carries no screen for a signed-out player: the "Sign in to see..." panels, the "Sign in to add songs" lines and the Guest word on the Settings door are deleted, because a phone with no account now only ever sees the sign-in screen or a guest's gig.
DECIDED: Opus high (src/App.tsx; nine UI files). Deleted, each only after a grep shows no caller is left: `SignInToBands` in src/bands-sheet.tsx and its uses in src/bands.tsx, src/band-page.tsx and src/plan-gig.tsx; the signed-out branch and its Sign in button in `MessagesScreen` (src/messages.tsx); `SignInToAdd`, the `SIGN_IN` words and the `onSignIn` prop of `SongList` and of the setlists list in src/library-lists.tsx; the Guest word and its branch on the Settings door in src/settings.tsx; the signed-out Sign in button in `GigViewScreen` (src/gig-view.tsx); the `onSignIn` props and `offerSignIn` that `App` passes down. Props that only existed to offer sign-in are removed from the component and from every caller in the same commit. A component whose `me` prop could be null keeps accepting what `App` can still pass (a guest id on the gig screens); where `App` can no longer pass null, the type says so. No words change on any screen a signed-in player or a guest can reach.
REJECTED: changing any reachable screen; deleting the sign-in screen's own words; deleting the invite lines in src/pending-invite.ts (the wall shows them); moving code between files (deletions only).
Ruled out: src/account.tsx and the wall (cooks signin-wall and signin-wall-cleanup); the guest home; src/styles.css and other stylesheets (a rule left unused is listed in REPORT for a later cook); the Worker.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md sections 1.1 and 5 (cook 17); `grep -n "onSignIn" src/*.tsx` at your start head (30 lines at 106e0cd, in App.tsx, band-page.tsx, bands-sheet.tsx, bands.tsx, gig-view.tsx, library-lists.tsx, messages.tsx, plan-gig.tsx).
NEEDS TERRY: none.
Context budget: 250K, reason: 9 files, App.tsx net-zero, deletions proven unreachable one by one.
Changes: removed: the "Sign in to see your bands.", "Sign in to see your messages.", "Sign in to add songs" and "Sign in to add songs you don't see." panels with their Sign in buttons, the "Sign in to see the setlists your bands share." line, the gig view's signed-out Sign in button, and the Guest word on the Settings door. None was reachable after cook signin-wall-cleanup.

## Owned files
src/bands-sheet.tsx, src/bands.tsx, src/band-page.tsx, src/plan-gig.tsx, src/messages.tsx, src/library-lists.tsx, src/settings.tsx, src/gig-view.tsx, src/App.tsx. No new check and no package.json line: the proof is that existing checks stay green and that the deleted words are gone.

## Rule flips
None should be needed: the four signin-flip cooks removed every case that looked at these screens. If a check still reads one of the deleted words, it was missed there. Words to grep in every scripts/check-*.ts before deleting anything, with where they were pinned at 106e0cd: "Sign in to see your bands." (check-band-dead-ends.ts:326, check-e2e-walks.ts:43, check-setlist-code.ts:248, check-ux-band-page.ts:174, check-ux-plan-gig-route.ts:179, check-ux-preview-entry.ts:136, check-gig-plan-record.ts:693 as a "must not show" assert, which stays true), "Sign in to see your messages." (check-screens.ts:120, check-ux-chat-rooms.ts:167), "Sign in to add songs" (check-my-songs-per-account.ts:35 and :519, the retired check-songs-signed-out-prompt.ts), "Sign in to see the setlists your bands share." (check-tab-retire.ts:42), `=== "Guest"` and `form === "guest"` (check-settings-panel.ts:346). Sheet-close helpers and storage keys are not touched by this cook. scripts/check-edit-cleanup.ts pins App.tsx line lengths (R3) and scripts/check-one-copy.ts its 500-line cap and the one-home helpers. A hit on a deleted word in a check that is not a "must not show" assert: `REPIN-NEEDED <check>:<line> <reason>` and stop; do not edit the check and do not keep the dead screen for it.

## Required test cases
- For each deleted component or branch: the grep that shows no caller, in REPORT, before its deletion commit.
- A signed-in player's `#/songs`, `#/setlists`, `#/bands`, a band page, the Plan gig route, `#/messages`, the gig view and Settings: page text and control boxes equal to the base at 360 and 1280 px, light and dark (the no-behaviour-change probe pattern: pinned build id on base and head).
- A guest's gig view and guest home: equal to the base the same way.
- A new phone: the sign-in screen, equal to the base.
- The built app no longer contains the five deleted sentences (grep of `dist/`).
### Tests the reviewer will expect
- `npm run build` clean: no unused import, prop or type left behind (`tsc --noEmit` is part of build).
- Also run: check:screens, check:one-copy, check:edit-cleanup (on LF text; it is CI-only on a Windows checkout), check:metronome-start, check:ux-shell-settings, check:settings-panel, check:signin-wall, check:guest-no-account.
- UI: the equal-to-base probe at 360/390/768/1024/1280 px, light and dark, for the screens above.
- Bite proof for the probe: change one word on a reachable screen and show the probe red.

## Evidence checklist
| Objective | One proof |
|---|---|
| each deletion was unreachable | the per-item caller grep in REPORT |
| no reachable screen changed | the base-versus-head probe table (screens x widths x themes), all equal |
| the dead words are gone from the build | grep of `dist/` for the five sentences: 0 lines |
| no check still reads them | grep of scripts/check-*.ts in REPORT |
| App.tsx net-zero or smaller | check:metronome-start G1 |
| build clean | `q -l build -- npm run build` exit 0 |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/signin-screens-cleanup worktree off origin/mls-int-20261113, after signin-wall-cleanup has merged. Before starting, read context/INDEX.md (your laptop's cooks\context\INDEX.md, read only) and open only what this job needs. Never push, deploy, run wrangler, or touch Live, main, Brian's repo or Cloudflare Access. No secrets. Deletions only; no new library, helper or component. Theme tokens, 44 px hit boxes and the anti-AI styling rules (no gradients, glows, glassy panels or card stacks) apply to anything you touch, and you should touch no styling. Any red check: `REPIN-NEEDED <check>:<line> <reason>` in REPORT and stop. App.tsx net-zero: check:metronome-start G1 (this cook should leave it shorter); no App.tsx line over 372 characters (measure on LF). If the code raises a product question, write it in QUESTIONS.md, commit, and stop. Named checks only, through `q`. Report: reports/signin-screens-cleanup/REPORT.md.
