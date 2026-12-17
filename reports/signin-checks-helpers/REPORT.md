## HANDOFF
GOAL: Checks get one shared way to start the app as a phone that signed in before, so the same checks pass on today's app and on the walled app, and one shared way to read the per-account storage the seeded phone writes. Tests only.
DECIDED: `returningPhone(site, userId = SEEDED_ID)` in scripts/app-page.ts seeds the `leadSheetsSignedIn` mark on every new document when it is absent (inside `try {} catch {}`), turns the Page domain on itself, and throws "returningPhone must run before the first load" off about:blank. New scripts/seeded-keys.ts (no imports): `SEEDED_ID = "check-player"`, `songDraftKey(ref, owner = SEEDED_ID)`, `personalJs(owner = SEEDED_ID)`. `apiVars(extra, env = process.env)` in scripts/api-session.ts builds the Worker vars, and `startApi` calls it. `ACCOUNT_REQUIRED: "1"` is set only when `MLS_ACCOUNT_REQUIRED=1`, and `extra` wins. The seven checks call `returningPhone` once, right after openSite. The 9 hand-spelled per-account reads go through seeded-keys.ts.
REJECTED: any product change; a skip-sign-in flag, global or route; seeding inside openSite; seeding the unnamed mark "1"; skipping, renaming or deleting a case; the six win32 `--no-sandbox` launch flags from d235f09 (no hang without them, see Rule flips).
Ruled out: `signUp` and its callers (cook signin-signup-ends); the 28 other never-sign-in checks (signin-checks-start-a/b); signed-out cases in checks that sign in (signin-flip cooks); scripts/chrome.ts and scripts/headless.ts.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.

Fix pass 1 of 1 for the self-check VERDICT FAIL at 279471b (reports/signin-checks-helpers/VERIFY.md). The Neon writer had left only the six launch-flag lines and five before logs. This pass writes the whole brief on Claude Opus 5.5.

## Commits
- 19d3c49: probes first, red at 279471b; the six `--no-sandbox` lines go back to the 5107f3c text.
- the next commit: helpers, seven checks moved, REPORT/FIX-PROOF/EDGE-CASES-row (before any after run).
- the commit after that: after-run and bite logs and the filled tables.

## Files created or edited (vs origin/mls-int-20261113)
scripts/app-page.ts, scripts/seeded-keys.ts (new), scripts/api-session.ts, scripts/check-beat-red.ts, scripts/check-edit-cleanup.ts, scripts/check-song-start.ts, scripts/check-text-default.ts, scripts/check-version-pill.ts, scripts/check-view-pill.ts, scripts/check-seed-and-labels.ts, and reports/signin-checks-helpers/ (REPORT.md, FIX-PROOF.txt, EDGE-CASES-row.md, logs/, probes/). No package.json, src/, worker/ or functions/ change. The repo-root VERIFY.md stays uncommitted: the self-check run wrote it, and this pass does not commit it.

## Reproduce, then fix (one line per finding)
| Finding | Red at 279471b | Green after |
|---|---|---|
| P1 no `returningPhone` | logs/probe-helpers-head-279471b.log: 7 x `FAIL check-<name> starts as a returning phone: 0 returningPhone call(s)`; logs/probe-returning-phone-head-279471b.log: ERR_MODULE_NOT_FOUND | logs/probe-helpers-after-1.log (7 x `1 returningPhone call(s)`), logs/probe-returning-phone-after-1.log (4 ok) |
| P1 no seeded-keys.ts | probe-helpers-head: `FAIL seeded keys mirror src/storage.ts: Cannot find module ...scripts\seeded-keys.ts` | probe-helpers-after-1: 6 ok lines comparing against the bundled src/storage.ts `saveSongDraft`/`savePersonal` |
| P1 hand-spelled keys | probe-helpers-head: `edit-cleanup lines 355`, `version-pill lines 97`, `view-pill lines 405, 408, 414, 433, 456, 566, 570` | probe-helpers-after-1: `none` in all seven |
| P1 no apiVars knob | probe-helpers-head: `FAIL knob: apiVars is not a function` | probe-helpers-after-1: 5 knob ok lines |
| P2 test cases absent | see the probe and bite sections below | see below |
| P2 untested `--no-sandbox` | d235f09 added the flag to six checks before any before run | 19d3c49 removes it. All seven before-1 runs pass without it (table below), so no flag is needed |
| P2/P2 paperwork | no REPORT, no after logs | this file, logs/ |

The probe also caught a defect in this pass's own first helper. Without `Page.enable`, CDP never ran the new-document script, so the mark stayed null (logs/probe-returning-phone-red-no-page-enable.log: `FAIL seeded on first load: mark null`). The fix is that `returningPhone` sends `Page.enable` itself. All seven checks already enable Page before they load, so they were unaffected. A future caller that skips appPage would not have been.

## returningPhone probe (reports/signin-checks-helpers/probes/probe-returning-phone.ts, not a case)
```
await returningPhone(site);
await site.send("Page.navigate", { url: `${site.origin}/#/songs` }); await ready("the first load");
report(mark() === SEEDED_ID, "seeded on first load");
await site.evaluate(`localStorage.clear()`); await reload();
report(mark() === SEEDED_ID, "re-seeded after clear and reload");
await site.evaluate(`localStorage.setItem("leadSheetsSignedIn", "other")`); await reload();
report(mark() === "other", "a mark the page set stays after reload");
const late = await returningPhone(site).then(() => "no error", (e) => e.message);
report(late === "returningPhone must run before the first load", "call after the first load throws");
```
Result: 4 ok, 0 FAIL (logs/probe-returning-phone-after-1.log): `seeded on first load: mark "check-player"`, `re-seeded after clear and reload`, `a mark the page set stays after reload: mark "other"`, `call after the first load throws: returningPhone must run before the first load`. probe-helpers-after-1.log: 32 ok, 0 FAIL.

## Knob probe
logs/knob-probe.log at d05b937, printing only `apiVars({}).ACCOUNT_REQUIRED`: `MLS_ACCOUNT_REQUIRED=1` prints `1` (exit 0). With the variable unset it prints `undefined` (exit 0). startApi uses it at scripts/api-session.ts:17: `const vars = apiVars(extra);`.

## Rule flips
| check:line | old | new | reason |
|---|---|---|---|
| beat-red:15, edit-cleanup:448, song-start:177, text-default:89, version-pill:277, view-pill:133 | d235f09: `..., process.platform === "win32" ? ["--no-sandbox"] : []` | the 5107f3c text (no flag) | Sandbox launch is allowed only after a hang. No run hung without the flag (before-1 table), so 19d3c49 removes it. check-seed-and-labels:149 had the flag at base and keeps it |
| version-pill:97 | ``const DRAFT_KEY = (id: number) => `leadSheetsSongDraft.${id}`;`` | `const DRAFT_KEY = (id: number) => songDraftKey(id);` | per-account key under the seeded id (reason 2) |
| edit-cleanup:355 | `localStorage.getItem("leadSheetsSongDraft.${OWN}")` | `localStorage.getItem(${JSON.stringify(songDraftKey(OWN))})` | reason 2 |
| view-pill:405, :408, :414, :433, :456 | `"leadSheetsSongDraft.701"` / `.702` | `${js(songDraftKey(701))}` / `702` | reason 2 |
| view-pill:566, :570 | `JSON.parse(localStorage.getItem("leadSheetsPersonal") \|\| "{}")[""]?.chordStyle ?? null` | `${personalJs()}?.chordStyle ?? null` | reason 2 |
Line numbers are at 5107f3c. Other edits are the allowed ones: each of the seven gets its `./app-page.ts` import plus one `await returningPhone(...)` line after openSite, and the three checks above get a `./seeded-keys.ts` import. check-song-start seeds `ACCOUNT.userId` (`u_song_start`), the id its own `/api/me` stub names (:156-157, unchanged). No local wrapper was needed. song-start:156-157 are not changed.

check:song-start S2 says "(also signed out)", but the stub answers `/api/me` with an account (:156-157) that the signed-out probe adopts (src/account.tsx:219-233). So S2 is signed in at base too. The name is kept.

## signUp and library unchanged
`git diff 5107f3c -- scripts/app-page.ts` has 0 removed lines. The new `returningPhone` block (+20 lines) moves `library` from :42 to :61 and `signUp` from :82-95 to :101-114, text unchanged:
```
  const library = () => until(`!!document.querySelector(".shell-header [aria-label=Settings]") || !!document.querySelector(".settings")`, "the library", 15000);
  const signUp = async (name: string) => {
    await openMenu();
    await pick("Sign in");
    const atStep = (step: string) => until(`document.querySelector(".account-sheet")?.dataset.step === ${js(step)}`, `the ${step} screen`);
    await atStep("start");
    await click("New here? Create an account");
    await type("Your name (what bandmates see)", name);
    await click("Sign in with Face ID or fingerprint");
    await until(`["nudge", "account"].includes(document.querySelector(".account-sheet")?.dataset.step)`, "the end of Create account");
    if ((await site.evaluate<string>(`document.querySelector(".account-sheet").dataset.step`)) === "nudge") await click("Not now");
    await atStep("account");
    await click("✕");
    await closeMenu();
  };
```

## Case counts (ok lines / FAIL lines)
All runs go through `q -l` (it runs in this shell), copied to logs/<name>-<before|after>-<n>.log. before-1 ran at 19d3c49: no flag, and the seven files equal the base text.
| check | before-1 | after-1 | after-2 | after-3 (closing) |
|---|---|---|---|---|
| beat-red | 2 / 0 | 2 / 0 | 2 / 0 | 2 / 0 |
| edit-cleanup | 9 / 0 | 9 / 0 | 9 / 0 | 9 / 0 |
| seed-and-labels | 3 / 0 | 3 / 0 | 3 / 0 | 3 / 0 |
| song-start | 11 / 0 | 11 / 0 | 11 / 0 | 11 / 0 |
| text-default | 5 / 0 | 5 / 0 | 5 / 0 | 5 / 0 |
| version-pill | 21 / 0 | 21 / 0 | 21 / 0 | 21 / 0 |
| view-pill | 16 / 0 | 16 / 0 | 16 / 0 | 16 / 0 |

## Bite table (reports/signin-checks-helpers/probes/bite.mjs, one throwaway run per site)
Each bite edits one line (marked `BITE-THROWAWAY`), runs the check through `q`, and restores the file. Afterward bite.mjs printed `BITE-THROWAWAY lines left: beat-red=0 edit-cleanup=0 seed-and-labels=0 song-start=0 text-default=0 version-pill=0 view-pill=0`, and `git status --short scripts` is empty. The green run for every site is after-2.
| site | throwaway edit | bite run | red line | green (after-2) |
|---|---|---|---|---|
| version-pill:968 | plant `songDraftKey(PORCH)` before the P11 Save assert | exit=1, logs/bite-version-pill-968.log | `FAIL P11 a switch asks first: after Save: stored=... checked="Original"` | version-pill-after-2.log |
| version-pill:980 | same, before the P11 Don't save assert | exit=1, logs/bite-version-pill-980.log | `FAIL P11 a switch asks first: after Don't save: stored=... checked="Original"` | version-pill-after-2.log |
| version-pill:1026 | same, before the P14 Save assert | exit=1, logs/bite-version-pill-1026.log | `FAIL P14 ...: after Save the draft or the question is still there` | version-pill-after-2.log |
| version-pill:1036 | same, before the P14 Don't save assert | exit=1, logs/bite-version-pill-1036.log | `FAIL P14 ...: after Don't save the draft is still stored` | version-pill-after-2.log |
| edit-cleanup:355 (now :356), read | `songDraftKey(OWN)` -> `songDraftKey(OWN, null)` in `readKeys` (the signed-out spelling) | exit=1, logs/bite-edit-cleanup-355-read.log | `FAIL N4 song page pinned: key-plus at 43: got ..."draft":null... want ..."draft":"{\"semitones\":1,...` (N1-N3, R1-R5 ok) | edit-cleanup-after-2.log |
| edit-cleanup:355, plant | plant `songDraftKey(OWN)` before every `mark()` | exit=1, logs/bite-edit-cleanup-355.log | `FAIL setup: timed out waiting for question after leave`, so N1, N2 and N4 report `screen did not render` | edit-cleanup-after-2.log |
| view-pill:566 | `personalJs()` -> `personalJs("")` | exit=1, logs/bite-view-pill-566.log | `FAIL V8 one label map: Nashville default stores 'nashville' (got null)` | view-pill-after-2.log |
| view-pill:570 | `personalJs()` -> `personalJs("")` | exit=1, logs/bite-view-pill-570.log | `FAIL V8 one label map: Chords default stores 'notes' (got null)` | view-pill-after-2.log |

The first edit-cleanup bite (plant) went red, but upstream of the assert. The planted draft changed what the app did, and setup stalled before N4 compared anything. It shows the app reads that exact key, but it does not bite N4 itself. So this pass added the read-only bite `edit-cleanup-355-read`, the same shape as the view-pill bites, and that one goes red at N4 and nowhere else. Both logs are kept.

## Seed-removal bite
`seed-removal-version-pill` comments out `await returningPhone(site);` in check-version-pill. Exit=1 (logs/bite-seed-removal-version-pill.log): `FAIL P11 a switch asks first: after tap outside: dialogs=0, selected=0, ...` and `FAIL P14 Save from Original lands on the saved version: after tap outside: ...`. Inferred, not traced: without the seed the phone is signed out, the draft lives under the signed-out key, and the seeded-key reads and the P11/P14 flow no longer line up. Measured: the check goes red without the seed and green with it (after-2). So the checks depend on the seed, and the seed is not decoration.

## EDGE-CASES rows
See EDGE-CASES-row.md.

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| seven checks start as a returning phone | probe-helpers: 7 x `1 returningPhone call(s)`, 32 ok / 0 FAIL; probe-returning-phone 4 ok / 0 FAIL; seed-removal bite red | PASS | logs/probe-helpers-after-1.log, -after-2.log, logs/probe-returning-phone-after-2.log, logs/bite-seed-removal-version-pill.log |
| each still green, same case count | counts table: 21 runs exit=0, ok/FAIL equal to before-1 in every run | PASS | logs/<name>-before-1.log, -after-1/2/3.log |
| per-account reads follow the seed | probe-helpers `none` x7; 9 bites exit=1: 8 at the named asserts, plus the edit-cleanup plant bite red upstream at setup (its read-only bite is red at N4); 0 BITE-THROWAWAY left | PASS | logs/probe-helpers-after-1.log, logs/bite-*.log |
| knob passes the var only when set | knob probe: `1` when set, `undefined` when unset | PASS | logs/knob-probe.log |
| product untouched | 0 files under src/, worker/, functions/, package.json; only the 10 scripts/ files above; signUp/library quote | PASS | `git diff --name-only origin/mls-int-20261113...cook/signin-checks-helpers` |
