# nav-hamburger: questions for the lead (2026-12-24)

## Q1. The named run needs three edits outside the Owned list. Accept them, or move the files into Owned?

The brief removes the header Back arrow and the tab row, and it needs check:routes, check:guest-no-account and
check:nav-hamburger at exit 0. Three files that are not on the Owned list (and not owned by any Wave 2 cook) drive the
removed controls:

- `scripts/app-page.ts:73`: the shared `closeMenu` taps `.shell-header [aria-label=Back]`. The brief removes it, and
  N3 forbids any header control labelled Back. Now it taps the Settings panel Close (1 line).
- `scripts/check-routes.ts`: SCREEN read `[role=tab][aria-selected]`; back was the header Back. Now it reads the menu's
  `aria-current` row and the leave row (11 lines).
- `scripts/check-guest-no-account.ts:277/340`: waited for `[role=tablist]`. Now it waits for `[data-nav=songs]`, and the
  "no tablist" assertion also requires no section rows, which makes it stricter (2 lines).

With the base copies of these three files on top of HEAD, check:routes, check:guest-no-account and check:nav-hamburger all
exit 1 (logs and first failures in REPORT.md, "Diff against the base"). So the scope guard and the named run cannot both
hold. The edits are on the branch (8ad4de6) and listed under Rule flips. Decide one of:
(a) accept them as they are and add the three files to the Owned list after the fact, or
(b) have them reverted and re-pinned by whoever owns those files (the named checks are red until then).

## Q2. Who closes check:lyric-edit L7?

**Closed in fix round 3.** Fixed in src/quick-edit.tsx (4301850), as the CoS note allows; check:lyric-edit L7b proves it. Earlier text:

REPIN-NEEDED check:lyric-edit:2093. On the base, the case's tap lands on the top's Nashville switch, which the tab row
pushes down, so it never tested the sheet. Without the tab row it can land on the take bar's Done, and
`src/quick-edit.tsx:725-733` then opens typing on the dblclick. It is green 7 runs in a row now, after 3 reds in 5 earlier.
The fix goes in src/quick-edit.tsx ("Do not touch") or in the case's tap point (check-lyric-edit.ts, not owned).

## Not decidable from this laptop

- "Nothing else broke" is UNPROVEN until CI Deep verify runs. This cook may not push, so it cannot start that run.
- The poteto-mode skill could not be loaded: the Skill tool refuses `pstack:poteto-mode` (disable-model-invocation). The user has
  to run `/pstack:poteto-mode` themselves.
