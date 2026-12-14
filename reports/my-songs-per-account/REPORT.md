## HANDOFF
GOAL: My Songs is kept per account: a second account on a phone sees none of the first account's songs or setlists, and no song already saved on a phone is lost when the switch turns on. The D40 "Sample" tag is not part of this cook; it moves to the held cook sample-tag-song-row.
DECIDED: Opus high (storage and sign-in paths). Terry, Dec 13 2:08 AM ET (t1737u): fix D2. Set MY_SONGS_PER_ACCOUNT to "1" in the test and production env vars (worker/wrangler.jsonc:33 and :56); the top-level vars stay empty. No Live deploy: the CoS deploys Preview. Songs already on a phone use what the code does now (src/storage.ts withoutOthers, src/backup.ts leftBy and setAside): songs with no owner mark go to the first account that backs up on that phone; when it signs out they are marked left by it (backup.ts leave, :219-226) and hidden from the next account (storage.ts withoutOthers, :545-550), and they move to its set-aside entry (leadSheetsSetAside.<account>, backup.ts setAside, :187-208) only when another account's backup writes the same key; never deleted. "Still in storage" means in leadSheetsLibraryV2 or that set-aside entry. First prove that with a test; change src/storage.ts or src/backup.ts only if a case fails. Guest mode (a phone that never signed in) stays as today. In worker/README.md:56 keep the table row and replace only its What cell with: "`1` keeps My Songs per account; the test and production configs set it to `1` (Terry, Dec 13 2026). Empty keeps My Songs per phone." Leave docs/PLAN-song-search-layers.md:600 as is (it already states the rule). The new check reads the switch from the config, not from a forced var: start the Worker with startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, MY_SONGS_PER_ACCOUNT: unstable_readConfig({ config: "worker/wrangler.jsonc", env: "test" }).vars.MY_SONGS_PER_ACCOUNT }) (only that one var from the config; its APP_ORIGIN and RP_ID are empty and would replace the test origin), so the "account switch" case is red on base and the mutation (test var back to "") turns it red. Do not add, change or remove any "Sample" tag or sample label; sample rows stay exactly as they are. Do not edit src/library-lists.tsx (the named hold-tip mutation is a temporary edit, reverted before commit, with a clean git diff --stat shown after it); if a required case cannot pass without it, write QUESTIONS and stop. Keep both <SongRowText song={song} chip /> calls byte-identical (check-theme-river-chip.ts:168).
REJECTED: deleting or moving any stored song; a per-phone fallback switch in the app; changing sign-in, passwords or backup row shapes; making sample items deletable, and the D40 "Sample" tag (both left for later cooks; the tag is held cook sample-tag-song-row).
Ruled out: src/account.tsx (cooks account-signout-handles and signed-out-session-probe); the song-search pages; an "empty My Songs" case: the 15 samples always list and cannot be deleted (storage.ts storedLibrary/mergeSeed, madeHere), and HoldTip's zero-row gate is already proven by check:hold-tip "no tip on a list with no rows".
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET2 D2, re-read at your start head: worker/wrangler.jsonc:33,56; worker/README.md:56; worker/room-backup.ts:9-13; scripts/check-library-consistency.ts:123-126 (asserts the switch is empty; flip it to "1" for test and production); src/storage.ts:534; src/backup.ts:246-251; scripts/check-library-consistency.ts:138 and :304 already run per-account cases.
NEEDS TERRY: none.
Decisions locked (planning grill): Terry, Dec 13 2026 (t1737u): My Songs per account, on in test and in the Live config; no Live deploy.
Context budget: 200K, reason: one switch plus one proof that old songs survive it.
Changes: none; no words, buttons or labels change. With the switch on, a second account on a shared phone lists only the samples and its own songs. Signed out after a sign-in, My Songs lists only the samples.

# REPORT: my-songs-per-account

Branch cook/my-songs-per-account off origin/mls-int-20261113 (start head 88448d3), head fd6356a. Laptop cook (Windows, headless Edge as `CHROME`). Nothing pushed or deployed; wrangler was never run; Live, main and Brian's repo untouched.

- `/pstack:poteto-mode`: the Skill tool refuses it (user-invoke-only, disable-model-invocation), so I worked the brief directly.
- WATCH rows in briefs/my-songs-per-account.checks.md were not run on the laptop: they are not pass conditions of this brief, and CI Deep verify on Linux is their gate (CLAUDE.md, Verify).

## What changed

| Commit | Files | What |
|---|---|---|
| cdc1f1c | scripts/check-my-songs-per-account.ts (new), package.json (one line) | Commit 1: the new check. Red by name on the start head (switch empty). |
| cccb8da | worker/wrangler.jsonc, worker/README.md, scripts/check-library-consistency.ts, the new check | `MY_SONGS_PER_ACCOUNT` = `"1"` in `env.test` and `env.production` (lines 33, 56). There is no top-level `MY_SONGS_PER_ACCOUNT` var, so the top-level config never turns it on. README row 56: only its What cell was replaced, word for word as briefed. The check:library-consistency config assert flipped (see Rule flips). Two test-side fixes in the new check: read song 30 from Cy's set-aside entry by name; count the tip's lines from its word boxes, not its border box. |
| 5cb4b23 | the new check | Each case and each sign-in starts on Node's own fetch, so a case that fails offline cannot stop later cases (seen under the offline-signs-out mutation). |
| fd6356a | the new check | Prettier format; no unused names (eslint). |

- src/storage.ts and src/backup.ts are unchanged. Every case passed on the existing code (withoutOthers, leave, setAside, arrive), so no gap needed a fix.
- src/library-lists.tsx is unchanged. Both `<SongRowText song={song} chip />` calls are byte-identical, and check:theme-river-chip passes.
- No Sample tag or sample label was added, changed or removed.
- docs/PLAN-song-search-layers.md:600 is unchanged.
- No words, buttons or labels changed.

## How the check works

scripts/check-my-songs-per-account.ts reads the switch from the config: `unstable_readConfig({ config: "worker/wrangler.jsonc", env: "test" }).vars.MY_SONGS_PER_ACCOUNT`. It prints that value on its first line. It starts one Worker with `startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, MY_SONGS_PER_ACCOUNT })`, taking only that one var from the config.

- **Phone cases** (account switch, songs before the switch, offline save, backup fails) run the app's own src/backup.ts and src/storage.ts, bundled, over a fake localStorage. They use password accounts against the real Worker. The network is mocked only by the check itself: offline means fetch throws, failure means a stub answers 500, and a timeout means a fetch that hangs and then rejects with TimeoutError.
- **Screen cases** (guest unchanged, hold tip across an account switch) run in headless Edge through `openSite(..., { showHoldTip: true })`, with passkey sign-up from Settings.
- All song and account names are made up. Values are written in the check, not imported.
- Screens: 20 shots, the guest prompt and B's tip at 360, 390, 768, 1024 and 1280 px, in day and stage. They are in C:/Users/order/cooks/reports/my-songs-per-account-shots (run with `SHOTS=`). At every size the check asserts that the line fits the screen, is one line, and that the tip's close button is at least 44 px.

What "songs before the switch" proves: a phone holds songs 30 and 31 with no mode key and no owner mark.
1. Cy signs in first and keeps both, and Cy's backup holds them.
2. Cy signs out: the list shows only the samples, and both songs are still in leadSheetsLibraryV2.
3. Dee signs in. Dee's backup holds Dee's own song 30. Dee sees only Dee's song. Old song 30 moves to `leadSheetsSetAside.<Cy>` byte for byte, and song 31 stays in leadSheetsLibraryV2.
4. Dee signs out: both old songs are still stored.
5. Cy signs in again: both are back in leadSheetsLibraryV2, same bytes.

## Red on the start head, and named mutations

Base: the check from commit 1, with the switch empty as on 88448d3. Log: C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-223651-346474-base-red.log. The `exit=1` it printed shows these results:
- FAIL: account switch, songs before the switch, hold tip across an account switch.
- ok: offline save, backup fails, guest unchanged. These guard today's behavior, so each one is proven by a mutation below instead.

Mutations run on the final head fd6356a, using C:/Users/order/cooks/reports/my-songs-per-account-proof/mutate.mjs. Each edit was temporary and reverted with `git checkout`. `git diff --stat` was empty after each revert (printed as `diff --stat after revert: []`).

| Mutation | Edit | Red cases (exit=1) | Log |
|---|---|---|---|
| switch-off (reviewer's) | wrangler.jsonc env.test `MY_SONGS_PER_ACCOUNT` back to `""` | account switch; songs before the switch; hold tip across an account switch | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225747-347996-head-mut-switch-off.log |
| tip-rows (brief's) | src/library-lists.tsx My Songs `<HoldTip rows={songs.length} />` | hold tip across an account switch | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225805-348034-head-mut-tip-rows.log |
| offline-signs-out | src/backup.ts syncBackup catch: status 0 signs out like 401 | offline save; backup fails | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225830-348072-head-mut-offline-signs-out.log |
| 500-signs-out | src/backup.ts syncBackup catch: status 500 signs out like 401 | backup fails | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225855-348110-head-mut-500-signs-out.log |
| guest-samples-only | src/storage.ts loadLibrary: signed out lists only the samples even with no mode key | guest unchanged; songs before the switch | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225920-348148-head-mut-guest-samples-only.log |

## Green 3 runs, and briefed checks

Every command below exited 0, as printed by `q`. All ran on fd6356a except the "b-" logs, which ran on 5cb4b23. The only change between those two heads is the new check's format plus the `SONG` rewrite, so check:one-copy was rerun on fd6356a.

| Command | Exit | Log |
|---|---|---|
| npm run check:my-songs-per-account (run 1, 7 ok) | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225634-347893-head-green-1.log |
| npm run check:my-songs-per-account (run 2, 7 ok) | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225658-347927-head-green-2.log |
| npm run check:my-songs-per-account (run 3, 7 ok) | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225723-347961-head-green-3.log |
| npm run build | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-224525-347037-b-build.log |
| npm run check:library-consistency (28 ok) | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-224534-347070-b-library-consistency.log |
| npm run check:song-search | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-224603-347113-b-song-search.log |
| npm run check:new-song | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-224646-347160-b-new-song.log |
| npm run check:setlist-builder | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-224757-347211-b-setlist-builder.log |
| npm run check:portable | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225006-347277-b-portable.log |
| npm run check:one-copy | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225946-348186-head-one-copy.log |
| npm run check:search | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225011-347340-b-search.log |
| npm run check:hold-setlists | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225041-347379-b-hold-setlists.log |
| npm run check:hold-tip (10 ok) | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225318-347454-b-hold-tip.log |
| npm run check:theme-river-chip | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225359-347496-b-theme-river-chip.log |
| npm run check:songs-signed-out-prompt (7 ok) | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225409-347529-b-songs-signed-out-prompt.log |
| npm run check:list-rows (10 ok) | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225430-347565-b-list-rows.log |

## Lint

package.json has no `lint` script; it has `lint:report`.
- `npm run lint:report` printed `lint: 0 errors, 0 warnings; format: 3 files differ` and exit 0. Log: C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225623-347858-lint-report2.log.
- The 3 files prettier flags are package.json, worker/wrangler.jsonc and scripts/check-library-consistency.ts. All three already differ from prettier on origin/mls-int-20261113. I changed one line in each (two in wrangler) and did not reformat them, because the brief allows one line in package.json and only the one assert in check-library-consistency.
- The new check is prettier-clean, and `npx eslint` on it exits 0.

## Rule flips

- check:library-consistency:123-126 (MAY-RE-PIN). The case "the switch defaults to off ... declare MY_SONGS_PER_ACCOUNT as empty" became "the switch is on in the test and production configs (Terry, Dec 13 2026): both declare MY_SONGS_PER_ACCOUNT as 1". It now asserts `"1"` for test and production. The top-level "never turns it on" assert is kept. This is forced by the brief's config change. No other check was re-pinned, and no REPIN-NEEDED arose.

## Brief conditions, checked against the branch (goal turn 2)

- What the player sees:
  - B sees only B's songs: "account switch", and "songs before the switch" as the second account.
  - A's songs come back when A signs in again: "account switch", same bytes.
  - Signed out after a sign-in, the list shows only the samples: asserted in the new check at lines 298 and 554.
  - A phone that never signed in is unchanged: "guest unchanged".
- Owned files: the diff against origin/mls-int-20261113 is the five owned files plus this report. src/, docs/ and scripts/check-hold-tip.ts have 0 diff lines.
- package.json: one added line.
- Both `<SongRowText song={song} chip />` calls are still there.
- Config, read with unstable_readConfig: test "1", production "1", top level unset.
- Commit 1 (cdc1f1c) is only the new check plus the package.json line.
- The `base-red` run exits 1 on purpose. It is the required red on the start head (commit 1 against the empty switch), not a pass condition. On the head, the same check exits 0 with 7 ok: C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/*-head-final.log.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| A then B sees no A songs | check:my-songs-per-account "account switch" (red on base and under switch-off; green 3/3) | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225634-347893-head-green-1.log |
| old songs survive the flip | check:my-songs-per-account "songs before the switch" (red on base and under switch-off; green 3/3) | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225658-347927-head-green-2.log |
| offline save works | check:my-songs-per-account "offline save" (red under offline-signs-out; green 3/3) | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225830-348072-head-mut-offline-signs-out.log |
| guest mode unchanged | check:my-songs-per-account "guest unchanged" (red under guest-samples-only; green 3/3) | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225920-348148-head-mut-guest-samples-only.log |
| backup fails keeps songs | check:my-songs-per-account "backup fails" (red under 500-signs-out; green 3/3) | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225855-348110-head-mut-500-signs-out.log |
| tip across a switch | check:my-songs-per-account "hold tip across an account switch" (red under tip-rows and switch-off; green 3/3) | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_my-songs-per-account_20261213-223004/tool-logs/20261213-225805-348034-head-mut-tip-rows.log |
