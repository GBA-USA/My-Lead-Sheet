## HANDOFF
GOAL: One home each for the frozen-song helper and the back icon; behaviour unchanged.
DECIDED: Terry card t1381s6568 (Dec 7 4:33 PM ET). Sonnet with Opus advisor. B3, lane B (GBA), after A1, B1 and B2 merge.
REJECTED: sharing the parse caches sentCache and parsedByText.
DONE MEANS: every evidence row passes; REPORT starts with this HANDOFF, ends with the EVIDENCE table.
SOURCE: river-inputs\PLAN.md section 3 row B3; scan T3.
NEEDS TERRY: none
Context budget: 150K

# REPORT: dedupe-two-helpers-sonnet (B3), 2026-12-08

Branch `cook/dedupe-two-helpers-sonnet`, base `origin/mls-int-20261113` at 0090c85. Not pushed.

## Result in one line

Back icon: done. One home, `BackIcon` in `src/controls.tsx`, and the rendered markup is byte-identical to the old copy.
Frozen-song helper: **dropped, by the brief's fallback**. The only change the brief allows in `src/storage.ts` (one `export`)
breaks `tsc -p worker`, which `check:setlist-builder` runs first. One owner decision is open (see "Open for Terry").

## Commits

| Commit | What |
|---|---|
| 660615a | `check:one-copy` gains one row: "back icon lives only in src/controls.tsx". Committed first, red at that commit. |
| 092bbc5 | `src/setlist-builder.tsx` imports `BackIcon` from `./controls` and deletes its own `BackMark`. `controls.tsx` unedited. |
| (this) | reports/dedupe-two-helpers-sonnet/REPORT.md and FIX-PROOF.txt |

`git diff --numstat origin/mls-int-20261113...HEAD` before the report commit: `scripts/check-one-copy.ts 1 0`, `src/setlist-builder.tsx 2 9`.
`src/storage.ts` and `src/band-library-model.ts`: 0 diff lines.

## Why the freeze half was dropped

The brief: "`freezeSent` band-library-model.ts:13 = `freezeContent` storage.ts:150. Keep one; storage.ts gets one `export` only.
If a storage digest pin moves, drop this half." PLAN row 15: "One `export` keyword only. If any digest pin moves, drop the freeze
half and keep the back-icon half."

1. No script hashes `src/storage.ts` (grep of every `storage.ts` mention in scripts/: they bundle or import it, none digests its text).
   So the digest trigger did not fire.
2. I made the allowed change: `export function freezeContent` in storage.ts, and band-library-model.ts imported it and dropped
   `freezeSent` (its own `sentCache` kept). `check:one-copy` passed with a frozen-song row (log `...001208-1775896-one-copy-after.log`).
3. But `npx tsc -p worker` then exits 2 (log `...001242-1775963-tsc-worker.log`): 15 errors in `src/storage.ts` (`localStorage`,
   `window`, `Storage`) plus `src/scroll-timing.ts` and `src/learn-result.ts`. Cause: `worker/room-gig.ts`, `worker/room-library.ts`
   and `worker/directory-inbox.ts` `import type` from `../src/band-library-model`, so the worker program (lib ES2022, no DOM) now
   type-checks storage.ts and its whole import graph. `check:setlist-builder` is `tsc -p worker && ...`, so it would go red.
   Fixing that needs a worker file or `worker/tsconfig.json`, which this brief does not own.
4. The other direction (home in band-library-model.ts, storage.ts imports it) works: `tsc -p worker` exit 0, `tsc --noEmit` exit 0
   (logs `...001837-1776307-alt-tsc-worker.log`, `...001840-1776339-alt-tsc-src.log`). But it changes storage.ts by +2/-12 lines
   (an import, the 10-line function, one call renamed). That is exactly what "one `export` only" forbids. Reverted; never committed.
5. So the storage.ts rule cannot hold with this half, which is the case the plan's fallback covers. I took it: freeze half dropped,
   back-icon half kept, and the frozen-song `check:one-copy` row is not in the branch. I rebuilt my own unpushed check commit so
   it carries only the back-icon row, so no row is added and then removed in history.

## Open for Terry (one decision, nothing blocks the back-icon half)

Freeze helper home, pick one:
- (a) Home `freezeSent` in `src/band-library-model.ts` (`export` added), storage.ts imports it: storage.ts +2/-12. Type-checks
  clean (step 4). Every script that bundles storage.ts would then also bundle band-library-model.ts and search.ts (no cycle:
  band-library-model imports only chordpro, search, share-rule types and types).
- (b) Keep storage.ts as home (one `export`) and change the three worker files to take `SongContent` from `../src/chordpro`
  instead of `../src/band-library-model` (worker files, another cook's ownership).
- (c) Leave both copies.
My read: (a) is the smaller risk. The brief's rule was written against a hash pin that does not exist.

## Cook lessons, proved

- paperwork: every claim above names its log under `C:\Users\order\cooks\runs\My-Lead-Sheet_dedupe-two-helpers-sonnet_20261208-001030\tool-logs\`.
  The EVIDENCE table quotes the exit line of each run. No EDGE-CASES row needed: no fix round, no behaviour change.
- weakened-check: the only check edit is one added `ONE_COPY` row (numstat 1 added, 0 deleted). No case removed, skipped,
  loosened or re-timed. All other rows read `ok` at base and after.
- cap-after-build: code committed (092bbc5) before any proof run; tree clean at every check run below.
- stale-ui, hit-target, state-machine: not touched. The back button keeps the same element, the same markup (byte-identical,
  see EVIDENCE) and the same parent button; no state moved. `check:setlist-builder` B38 (the couldn't-load sheet closes with the
  builder's own mark) and the 360/390 px cases still pass.

## Notes

- `/pstack:poteto-mode`: the Skill tool refused it ("disable-model-invocation ... reserved for explicit user invocation"). I worked the brief without it.
- The worktree had no `node_modules`; `npm ci` (exit 0) installed it. esbuild/workerd postinstall scripts were skipped by allow-scripts; build and checks ran fine.
- Browser check ran on Windows with Edge (`CHROME` = msedge.exe), not Linux Chrome. No pixel pins added.
- No lint script in package.json (`grep -c '"lint"' package.json` = 0), so lint is not applicable.
- Frozen files (gig-state.ts, scroll-timing.ts, look-ahead.ts), scripts/ci-shard.mjs, controls.tsx, package.json: untouched.
- A stray copy of the base log sits at `C:\Users\order\cooks\reports\dedupe-two-helpers-sonnet\one-copy-base.log` (inside the write jail, outside the repo).
- The behaviour probe for the icon is `%TEMP%\b3-icon-probe\probe.mjs <tree> <probe dir>`: it bundles today's `BackIcon` and the
  base `BackMark` (taken with `git show 0090c85:src/setlist-builder.tsx`, lines 790-796) and compares `renderToStaticMarkup`.

## EVIDENCE

| Objective | Proof | Result |
|---|---|---|
| one back icon | `check:one-copy` at 660615a (check only, src untouched): `q: [one-copy-at-check-commit] exit=1`, only FAIL `back icon lives only in src/controls.tsx (found in: src/controls.tsx, src/setlist-builder.tsx)`. Log `20261208-001349-1776010-one-copy-at-check-commit.log` | fails at base |
| one back icon | `check:one-copy` at 092bbc5: `q: [one-copy] exit=0`, `ok   back icon lives only in src/controls.tsx (found in: src/controls.tsx)`, `all passed`. Log `20261208-001718-1776170-one-copy.log` | **PASS** |
| behaviour unchanged (icon) | `q: [icon-markup] exit=0`, both render `<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path d="M10.5 3.5 5.5 8l5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></path></svg>`, `SAME markup`. Log `20261208-001805-1776262-icon-markup.log` | **PASS** |
| one frozen-song helper | the allowed change breaks the worker type-check: `q: [tsc-worker] exit=2` (log `20261208-001242-1775963-tsc-worker.log`); dropped per the brief's fallback. | **NOT DONE (dropped by the brief's fallback; Terry picks a/b/c)** |
| caches separate | `git diff origin/mls-int-20261113...HEAD -- src/storage.ts src/band-library-model.ts` = 0 lines; `sentCache` and `parsedByText` untouched | **PASS** |
| caches separate | `check:band-library`: `q: [band-library] exit=0`, `check:band-library passed` (log `20261208-001417-1776079-band-library.log`) | **PASS** |
| caches separate | `check:setlist-builder` (runs `tsc -p worker` first): `q: [setlist-builder] exit=0`, `all passed` (log `20261208-001453-1776109-setlist-builder.log`) | **PASS** |
| build | `npm run build`: `q: [build] exit=0` (log `20261208-001406-1776050-build.log`) | **PASS** |
| lint | no lint script in package.json | n/a |
