## HANDOFF
GOAL: Display names can't hide behind invisible or direction-flipping characters, and member lists show who is who.
DECIDED: Opus high, after removed-member-message (band-page.tsx). worker/directory-account.ts displayName (:105-108) strips bidi controls (U+202A-202E, U+2066-2069, U+200E, U+200F, U+061C) and zero-width characters (U+200B, U+200C, U+2060, U+FEFF, and U+200D except inside an emoji sequence: remove it with /(?<!\p{Extended_Pictographic}[\u{FE0F}\u{1F3FB}-\u{1F3FF}]?)\u200D|\u200D(?!\p{Extended_Pictographic})/gu, so joined emoji such as \u{1F469}\u200D\u{1F4BB} and \u{1F468}\u200D\u{1F469}\u200D\u{1F467} stay whole) before trim and length; empty after = bad-name. The band member row (src/band-page.tsx:697-701) shows @handle in muted text in a new element after the name span, never inside li > span:first-child (check-bands.ts:189, check-hold-members.ts:127, check-band-library.ts:371, check-member-confirms.ts:249, check-e2e-walks.ts:355 pin that span's exact text); src/bands-model.ts Member gains handle?: string; the Room has no handles (members table, room-members.ts:26): fill handle on the Directory side with one helper in worker/room-members.ts applied to every BAND_ROUTES reply that returns a BandView (e.g. POST /api/bands/open :287-290); no Room schema change. Apply the same strip to the Google name at worker/directory-account.ts:287.
REJECTED: refusing duplicate names (people share names); renaming existing accounts.
Ruled out: friend request enumeration (V3-13, P3); band names.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET3 V3-12 (lane 2 B-3): displayName trims and length-checks only (/workspace/groovist-qa-2026-12-14/VET3.md), re-read at your start head.
NEEDS TERRY: none. Terry go Dec 14 2026 6:32 AM ET (pt1867u, "fix the twelve that you verified").
Context budget: 200K. One slice; if it needs more, split it.
Changes: member rows show @handle beside the name.

# REPORT: display-name-clean

Worktree `C:\Users\order\cooks\wt-mls-display-name-clean`, branch `cook/display-name-clean`, base `origin/mls-int-20261113` = 7dd442f. Nothing pushed, deployed or run with wrangler. Live, main, Brian's repo and Cloudflare Access untouched. Two sessions worked on this: session 0 did the work and hit its context budget, and session 1 (this one) wrote this report and re-ran the named checks.

## Done

- **Names lose invisible characters.** `worker/directory-account.ts` now has `cleanName`, which runs before trim and length:
  - `HIDDEN` removes bidi controls U+202A-202E, U+2066-2069, U+200E, U+200F and U+061C, plus zero-width U+200B, U+200C, U+2060 and U+FEFF.
  - `LOOSE_JOINER` removes any U+200D that is not inside an emoji sequence.
  - `displayName` uses it, and a name that is empty after cleaning is refused as `bad-name`.
- **Google names are cleaned too.** The new-Google-account name gets the same clean. It is then cut to 40 characters and cleaned again, because the cut can leave a joiner at the end with no emoji after it.
- **Members rows show @handle.** `src/bands-model.ts` `Member` gains `handle?: string`. `worker/room-members.ts` `withHandles(c, view)` fills each member's handle from the Directory `users` table in one SQL query (`json_each`). It runs on every `BAND_ROUTES` reply that returns a BandView: create, open, join, make-admin, remove-admin, remove and settings. The Room schema is unchanged.
- **The @handle sits outside the name span.** In `src/band-page.tsx` the Members row shows `<small style={HANDLE_LINE}>@handle</small>` right after the name span, never inside `li > span:first-child`, so the five checks that pin that span's exact text still read the same. The `<small>` is muted by the existing `.friends-list small` rule (the `--text-dim` token). It stays on one line and ends in an ellipsis when long (`flex 1 1 auto`, `minWidth 0`, `maxWidth 100%`, `nowrap`, `overflow hidden`, `text-overflow ellipsis`).
- **New check** `scripts/check-display-name-clean.ts`, registered as `check:display-name-clean` with one line in package.json. It was committed first (ef9429b) and the fix came after (e02183c). Its cases:
  - `bidi zero-width (displayName)`: U+202E after "Ana" and U+200B inside "Ana" both save as "Ana". Every listed code point goes. A name of only zero-width characters is `bad-name`.
  - `bidi zero-width (seeded 500)`: 500 seeded strings run through displayName and are checked against a code-point oracle. No listed code point may stay, and U+200D may stay only between two pictographs. A failure prints its seed. Session 0's run: seed 20261215 {"saved":460,"refused":40,"stripped":409,"keptJoiner":14}.
  - `bidi zero-width (sign-up API)` and `bidi zero-width (Google name)`: the same rule through the real Worker routes. The Google case includes a long name cut at 40.
  - `accents emoji (displayName)`: accented names, "Sam" + woman + ZWJ + laptop, and family (man + ZWJ + woman + ZWJ + girl) + " Lee" stay whole, as do skin-tone and FE0F sequences. "A" + U+200D + "na" saves as "Ana".
  - `accents emoji (sign-up API)`: a joined-emoji name is saved whole through the real sign-up route.
  - `member row handle (every BandView reply)`: every BandView reply from BAND_ROUTES carries each member's handle.
  - `member row handle (Members row at every width, light and dark)`: headless Edge with the real app. The name span reads exactly as before, the @handle comes after it on one line with an ellipsis, and it is whole and on screen. The case runs at 360, 390, 768, 1024 and 1280 px, under day and stage themes, with 44 px hit boxes on the row's buttons.

## Bite proof per case

**Red on the old code, by name.** I ran the final check against the base source (7dd442f). Seven cases failed. The one that passed, `accents emoji (sign-up API)`, passes on base by design: the old code already kept joined emoji whole, and the case guards that the fix does not break them. Log: `tool-logs\20261215-012824-511618-red-base-final.log`. The first red run at the check commit is `tool-logs\20261215-011442-510732-red-old-3.log`.

```
FAIL bidi zero-width (displayName): "Ana\u202E" saves as Ana
FAIL bidi zero-width (seeded 500): seed 20261215 (DNC_SEED=20261215, string 0) input U+200E U+00F8 U+00DF U+202D U+200E U+1F467: kept U+200E in U+200E U+00F8 U+00DF U+202D U+200E U+1F467
FAIL accents emoji (displayName): "A\u200Dna" saves as Ana
FAIL bidi zero-width (sign-up API): a password account named Ana\u202E is saved as Ana
FAIL bidi zero-width (Google name): a Google name loses its invisible characters
ok   accents emoji (sign-up API)
FAIL member row handle (every BandView reply): POST /api/bands/create: 01M9W66V0KDWQ17EF2RKVFG91R carries @samrivera
FAIL member row handle (Members row at every width, light and dark): 360 px day: Sam RiveraAdmin's row has an @handle after the name
```

**Mutants.** `reports/display-name-clean/mutate.mjs` puts each mutant into a scratch copy, runs the check, and records which case goes red. All 15 were KILLED, each by the case it targets (log `tool-logs\20261215-013328-511952-final-mutate.log`, full FAIL lines in `reports/display-name-clean/mutate-results.txt`):

| Case | Mutants that turn it red |
|---|---|
| bidi zero-width (displayName, seeded 500, sign-up API) | M1 (no strip at all), M3 (every U+200D kept) |
| bidi zero-width (Google name) | M6 (Google name left uncleaned, the old line), M7 (no second clean after the 40 cut) |
| accents emoji (displayName, sign-up API) | M2 (every U+200D dropped), M4 (a joiner with no emoji after it is kept), M5 (a joiner after a skin tone or FE0F is dropped) |
| member row handle (every BandView reply) | M8 (settings reply), M9 (open reply), M10 (join reply), each without handles |
| member row handle (Members row) | M11 (@handle inside the name span), M12 (@handle may wrap), M13 (no ellipsis), M14 (zero flex basis squeezes the @handle), M15 (no @handle on the row) |

## UI sweep

The `member row handle (Members row at every width, light and dark)` case asserts the row at 360 and 390 px (phones), 768 and 1024 px (tablets and an unfolded Fold) and 1280 px (laptop), each under `data-theme` day and stage. At each one it checks:
- the name span's exact text is unchanged
- the @handle comes after the name span, outside it
- the @handle is one line, with an ellipsis when long, whole and on screen
- the @handle colour is the muted theme token
- the row's buttons have 44 px hit boxes

Screenshots: `C:\Users\order\cooks\reports\display-name-clean\shots\members-{360,390,768,1024,1280}-{day,stage}.png`. I looked at 360 and 1280 and they are right. `prefers-reduced-motion` does not apply because the change adds no motion. Only theme tokens are used (an existing `.friends-list small` rule, no new colours).

## Rule flips

None. No check was re-pinned. The checks that pin the name span's exact text are unaffected, because the @handle sits outside that span.

## REPIN-NEEDED

None.

## Lint and format

package.json has no `lint` script, only `lint:report`. Running ESLint on the changed files leaves 2 errors and 6 warnings, and all of them exist on base too: `band-page.tsx:218` set-state-in-effect, and the unused `_` in `directory-account.ts` (`:487` on base, `:496` here). `lint:report` also flagged 2 errors in mutate.mjs, fixed in 6c93f1e. Prettier: my new lines follow it, and the 2 new files pass `prettier --check`. package.json, band-page.tsx, directory-account.ts and room-members.ts already fail Prettier on base.

**Session 1.**
- `lint:report` at head exits 0 and prints `lint: 2 errors, 6 warnings; format: 4 files differ` (log `tool-logs\20261215-014204-512399-s1-lint-report.log`).
- ESLint (JSON output) on the base copies of the same files gives the same 2 errors and 6 warnings:
  - band-page.tsx: 215, 218 (error, set-state-in-effect), 219, 226, 235, 239, 251.
  - directory-account.ts: 487 (error, no-unused-vars). It moves to 496 at head because 9 lines were added above it.
- `prettier --check` on base: the same 4 files differ.

The branch adds no lint findings and no new format differences.

**Files in the diff.** Six code files are owned by the brief: worker/directory-account.ts, worker/room-members.ts, src/band-page.tsx (member row only: the `HANDLE_LINE` style, the row's doc comment and one `<small>` after the name span), src/bands-model.ts, scripts/check-display-name-clean.ts and package.json (one line). The five files under `reports/display-name-clean/` are paperwork the brief requires: REPORT.md and FIX-PROOF.txt (PAPERWORK PATH), mutate.mjs and mutate-results.txt (bite proof), and EDGE-CASES-row.md (the EC row, since `cooks/EDGE-CASES.md` is outside this run's write jail).

## EDGE-CASES row

The ready-to-paste row is in `reports/display-name-clean/EDGE-CASES-row.md`, claiming **EC-234**. On Dec 15 in session 1, `cooks/EDGE-CASES.md` tops out at EC-220, and the highest id claimed in another worktree's row is EC-231, so EC-234 is free. Grep again before pasting.

## QUESTIONS

1. **poteto-mode was not loaded.** The Skill tool refuses `pstack:poteto-mode` (disable-model-invocation; user-invoke only) in both sessions. I worked the brief without it.
2. **VET3.md could not be read here.** `/workspace/groovist-qa-2026-12-14/VET3.md` is on the box, not this laptop. I re-read the finding in the code at start head 7dd442f instead: displayName only trimmed and length-checked. The finding holds.
3. **Band names get the same clean.** `POST /api/bands/create` uses `displayName` for the band name, so band names now lose the same characters too. The brief ruled band names out of scope. The side effect only removes invisible characters, but I'm flagging it in case you want band names left alone.
4. **The brief's regex was rewritten to pass ESLint.** ESLint `no-misleading-character-class` rejects the brief's `[\u{FE0F}\u{1F3FB}-\u{1F3FF}]?`. It is written as `(?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])?`, which matches the same set.
5. **Some members show no @handle.** A member with no account row gets no handle, so their row shows none. A BandView cached on the phone from before this change has no handles until the next reply. The row shows the name alone and nothing breaks.
6. **Handle style is inline.** The brief owns no CSS file, so the @handle's layout is an inline style constant, `HANDLE_LINE` in band-page.tsx. Its colour comes from the existing `.friends-list small` rule.
7. **Mutants M1-M3 first read SURVIVED by mistake.** On the first mutate run, M1-M3 showed SURVIVED with no case output: `tsc -p worker` had stopped on unused constants, so the check never ran. I rewrote those mutants, and the script now labels such a run NO RUN instead of SURVIVED.
8. **The first check commit held raw invisible characters.** In ef9429b the check file held raw invisible characters, because the edit tool decodes `\u` escapes. e02183c fixed this, and a node scan shows 0 raw invisibles in the final tree.

## Fix round (laptop check of PR #259 at f585209)

Worktree `C:\Users\guard\cooks\wt-fix-pr259`, detached at f585209. Fix commit 60e7a7e. Logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-display-name-clean-fix_20261215-022321\tool-logs\`. Nothing was pushed, merged or deployed.

- [x] P0 | CLASS=other | scripts/check-display-name-clean.ts: hard-coded credential (added line 200). **FIXED in 60e7a7e.** The mock Google client secret now comes from `DNC_GOOGLE_CLIENT_SECRET`, or from a fresh `randomUUID()` each run. The value was never a real credential, since only the check's own mock Google reads it, but it was a literal in the diff and the guardrail was right to flag it. Proof is the new case `no literal credential` in `check:display-name-clean`. It runs the guardrail's own regex (cooks `guardrails-lib.ps1:91`) over this PR's five code files.
  - Red first. With only the case added, the check reported `FAIL no literal credential: a credential literal sits at scripts/check-display-name-clean.ts:213` (line 200 at f585209, moved down by the new case), and every other case was ok. `q: [red-head] exit=1`, 20261215-022508-1250-red-head.log.
  - Green after. `q: [green] exit=0` with the random secret (20261215-022627-2104-green.log). `q: [green-env] exit=0` with `DNC_GOOGLE_CLIENT_SECRET` set, on the final bytes after prettier (20261215-022732-1870-green-env.log). `npm run build` gave `q: [build] exit=0` (20261215-022603-2075-build.log).
  - Whole diff. With the same regex over every added line from 7dd442f, f585209 has 1 hit and 60e7a7e has 0.
- P3 CLASS=paperwork, REPORT.md:23. **FIXED in 60e7a7e.** "Directory `accounts` table" now reads "`users` table", which matches `worker/room-members.ts:245` (`SELECT user_id, handle FROM users ...`).
- The other P3 nits are not on the failing list, so this round leaves them alone.

Make it impossible. The guard is level 4, an assertion in this PR's own check. Levels 1 to 3 would reach outside this PR: `scripts/check-google.ts:7`, `check-ux-invite-links.ts:20` and `check-ux-passkey-msg-fix.ts:8` carry the same literal, so a lint rule would fail on files this PR does not own. The follow-up for CoS is one `mockGoogleClient()` in `scripts/mock-google.ts` that makes the per-run secret, with those three checks moved onto it. FIX-PROOF.txt: CHECK=check:display-name-clean, CLASS=other.

## Checks run

All logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_display-name-clean_20261215-010811\tool-logs\`. Every run went through `q`. Session 0 ran them at 6c93f1e and session 1 at 08fdb08; the code is the same at both, because 08fdb08 adds only report files.

| Run | Session 0 (6c93f1e) | Session 1 (08fdb08) |
|---|---|---|
| build | exit 0, 20261215-012924-511716-final-build.log | exit 0, 20261215-013703-512047-s1-build.log |
| check:display-name-clean, run 1 | exit 0, 20261215-012933-511745-final-green1.log | exit 0, 20261215-013712-512094-s1-dnc1.log |
| check:display-name-clean, run 2 | exit 0, 20261215-012945-511777-final-green2.log | exit 0, 20261215-013723-512133-s1-dnc2.log |
| check:display-name-clean, run 3 | exit 0, 20261215-012956-511808-final-green3.log | exit 0, 20261215-013736-512168-s1-dnc3.log |
| check:hold-members | exit 0, 20261215-013008-511839-final-hold-members.log | exit 0, 20261215-013748-512201-s1-hold-members.log |
| check:ux-band-page | exit 0, 20261215-013215-511884-final-ux-band-page.log | exit 0, 20261215-013954-512276-s1-ux-band-page.log |
| check:friends | exit 0, 20261215-013306-511921-final-friends.log | exit 0, 20261215-014046-512327-s1-friends.log |
| mutants M1-M15 | 15/15 KILLED, 20261215-013328-511952-final-mutate.log | not re-run (code unchanged) |
| red on base (7dd442f) | 7 FAIL by name, 20261215-012824-511618-red-base-final.log | not re-run (already proven) |

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| invisible chars stripped | check:display-name-clean "bidi zero-width" (displayName, seeded 500, sign-up API, Google name); red on base, M1/M3/M6/M7 KILLED | PASS | C:\Users\order\cooks\runs\My-Lead-Sheet_display-name-clean_20261215-010811\tool-logs\20261215-013736-512168-s1-dnc3.log |
| normal names kept | check:display-name-clean "accents emoji" (displayName, sign-up API); red on base for "A" + U+200D + "na", M2/M4/M5 KILLED | PASS | C:\Users\order\cooks\runs\My-Lead-Sheet_display-name-clean_20261215-010811\tool-logs\20261215-013736-512168-s1-dnc3.log |
| handle shown | check:display-name-clean "member row handle" (every BandView reply; Members row at 360/390/768/1024/1280 px, day and stage); red on base, M8-M15 KILLED | PASS | C:\Users\order\cooks\runs\My-Lead-Sheet_display-name-clean_20261215-010811\tool-logs\20261215-013736-512168-s1-dnc3.log |
| no literal credential in the diff | check:display-name-clean "no literal credential"; FAIL at f585209, ok at 60e7a7e (random and env secret) | PASS | C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-display-name-clean-fix_20261215-022321\tool-logs\20261215-022732-1870-green-env.log |
