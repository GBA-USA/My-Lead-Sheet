# seed-fixture

GOAL: Test scripts use their own copy of the 15 seed songs instead of the song list bundled in the app. The app itself does not change.

No script reads `data/library.json` any more except `scripts/check-library.mjs`, and `check:seed-fixture`, which compares bytes. The scripts read `scripts/fixtures/seed-15.json`, a byte copy. `src/`, `worker/` and `data/` are untouched. Branch `cook/seed-fixture`, check at `49c7b9e4`, conversion at `e9e04c78`, browser helper at `3b9b0185`, base `db3c1be9`. Nothing was pushed, merged or deployed.

There is no REPIN-NEEDED. Every existing check I ran passed, but I ran 16 of them. The Linux Deep verify covers the rest.

## Read this before the starter-songs-swap cook

The helper alone will not keep the 15 songs on a phone once the app stops bundling them. I bundled `src/storage.ts` with an empty song list and gave it the text the helper stores. It kept 0 of 15 songs.

The cause is `mergeSeed` in `src/storage.ts`. A song whose `seedPrints` entry still matches counts as an untouched built-in, so a build that does not bundle it drops it. The brief asks for today's exact text, `seedPrints` included, so this cook stores that. The swap cook has to choose what the helper stores next. It also has to choose what happens to the untouched songs on players' phones.

## What changed

- `scripts/codemods/seed-fixture.mjs` converted 98 reads in 97 files. The brief estimated about 114. It edits syntax, not text, so comments, labels and web addresses stay as they were.
- `scripts/app-page.ts` has a new `seedLibrary`, which `appPage` and `returningPhone` both call. It stores the songs only when the phone holds no library under the new key or the old one.
- `seedLibrary` gets its text from the app's own `withOwnLibraryItems`, bundled with the fixture as the seed. No storage code is copied into the scripts.
- It stores when the page has been parsed. That is after any script a check adds for new documents and before the app runs, so a check's own data is always there first.
- It also stores `leadSheetsAccountRequired` as `"1"` when that key is unset. The app reads "no library" as a brand-new phone, so an early library alone would have turned the sign-in wall off. `check:signin-wall` passes with the helper on.

## Excluded files

The conversion ran with `--exclude scripts/check-live-return.ts,scripts/check-live-tempo-save.ts`. Neither file exists on this base, so nothing was skipped. The other files on the parallel cooks' list are in `src/`, which the codemod never opens.

After those cooks merge, run `node scripts/codemods/seed-fixture.mjs` with no option. If either script reads `data/library.json`, `check:seed-fixture` stays red and names it until then.

## Headless checks that do not use the helper

181 checks open a headless browser, not counting `check:seed-fixture`. 149 go through `appPage` or `returningPhone`, directly or through `scripts/headless.ts`. 32 do not, so they still get their songs from the bundled list. The count follows imports and calls in the source.

- These 23 never import `scripts/app-page.ts`: account-delete, account, api, backup-on-hide, backup-periodic-pull, backup, band-chart-room, build-once, chords, file-urls, gig-corners, google, headers, leader-drawer, live-bar-slim, look-ahead, metronome-icon, p4-pins, password, session-security, setlist-song-length, stage, ux-passkey-msg-fix.
- These 9 import it only for other helpers: abuse-hardening, band-status, fanout, links, mirror, original-key-button, settings-panel, tabs-session-end, ux-sheet-controls-save.

## Mentions of data/library.json that stay

These are not reads of the repo's file, so the codemod and the check leave them alone. The first three ask the built site for its own copy, so the swap cook may need to change them.

- `scripts/check-song-import.ts:1406` fetches `/data/library.json` from the page.
- `scripts/check-security-headers.ts:151` lists it as a web address.
- `scripts/check-add-songs-az.ts:502` opens it as a page without the app.
- `scripts/check-seed-and-labels.ts:126` reads the copy inside the build. Its line 21 now reads the fixture, while its messages still say `data/library.json`. The two files are byte-equal, so it still covers the shipped text.
- `scripts/check-build-once.ts:429`, `scripts/build-cache.ts:27` and `scripts/check-file-urls.ts:173` name the path in a list, a comment and a sample.

## Checks run

| Check | Result |
|---|---|
| `check:seed-fixture` | Passed, 56 s alone. Also passed twice with a second copy running beside it. |
| `build`, `check:portable`, `check:one-copy`, `check:stage`, `check:file-urls`, `check:ci-shard`, `check:check-names` | Passed |
| `check:signin-wall`, starts with an empty browser, uses `appPage` | Passed |
| `check:seed-and-labels`, starts with stored data, uses `appPage` and `returningPhone` | Passed |
| `check:chordpro-phone`, uses an older build's library | Passed |
| `check:library`, `check:storage`, `check:music`, `check:search`, `check:account-library`, `check:fit`, `check:learned` | Passed |

Two gates failed once and passed on one rerun with nothing beside them.

- `check:one-copy` named a file in `worker/.wrangler/tmp`, a temporary folder that `check:chordpro-phone` had open at the time.
- `check:stage` failed two cases that need two taps inside one bar of music. Two other suites were running.

An earlier `check:seed-fixture` timed out waiting for the first screen. The cause was the check starting three new browsers at once. The app draws nothing until its database opens, and a first screen then took 9 to 12 s, against 1.2 to 1.5 s for one browser. The check now opens one browser at a time. No timeout was widened.

## Open items

- `context/INDEX.md` is not in the repo. I read `C:\Users\guard\cooks\context\INDEX.md`.
- I did not find Fable `PLAN.md` C7 or `COS-DECISIONS.md`. I worked from the brief.
- `check:seed-fixture` has no recorded time in `scripts/ci-shard.mjs`, so CI plans it at the default. That file is outside this cook.
- The check requires the fixture to equal `data/library.json`. The swap cook has to retire that case, and the cases that compare with a phone the helper never touched.

## Skills

pstack `poteto-mode` with the Claude Code adapter and the Refactoring playbook, the principles `build-the-lever`, `make-operations-idempotent`, `prove-it-works`, `sequence-verifiable-units`, `test-behavior-not-implementation` and `laziness-protocol`, plus `unslop` and `technical-writing`. I read `no-comments` but did not run it, because it needs a subagent tool this session does not have. `/deslop` is not installed.

## Self-check

One pass. P0, P1 and P2: none open. P3: the converted path in files that used `../data/library.json` is `../scripts/fixtures/seed-15.json`, which leaves `scripts/` and comes back. One rule for every form was worth more than the shorter path.

## HANDOFF

Logs are in `C:\Users\guard\cooks\runs\my-lead-sheet_seed-fixture_20261230-043244\tool-logs`.

| Objective | Proof | Result (PASS/FAIL/UNPROVEN) | Log path |
|---|---|---|---|
| Scripts read the fixture; check fails without it or on a changed fixture | `check:seed-fixture` exit 0; exit 1 at commit 1 and for both mutations | PASS | `20261230-052811-315254-seed-fixture.log`, `*-commit1-red.log`, `*-mutants.log` |
| Codemod matches the hand edit and is idempotent | `cmp` finds no difference; second run changes 0 files | PASS | `reports/seed-fixture/FIX-PROOF.txt` |
| Browser helper stores the same text and keeps existing data | `check:seed-fixture` helper cases; 4 helper mutants exit 1 | PASS | `20261230-052811-315254-seed-fixture.log`, `*-mutants.log`, `*-mutant7-and-commit1.log` |
| Build, portable, one-copy and representative checks green | `build`, `check:portable`, `check:one-copy`, `check:stage` exit 0 | PASS | `20261230-053415-315685-gates.log` |
| All 97 converted checks green | Linux Deep verify, run later by Chief of Staff | UNPROVEN | none |
