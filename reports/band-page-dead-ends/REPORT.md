## HANDOFF
GOAL: A band link that does not open shows a plain page with a way back and no false "not in this band" toast appears after sign-out.
DECIDED: Opus high (band-page.tsx failed review rounds in the last 14 days, so the hard gate forces Opus). Base origin/mls-int-20261113. Parallel with every other cook; no file overlap.
REJECTED: changing worker routes or error reasons; touching the Members rows (hold-members-rows is merged); changing the role=tab markup (18 checks pin it; left for a later pass).
Ruled out: Make admin and Remove copy (cook member-confirms owns band-page.tsx next). D37a is dropped: the New band input already has a visible label (src/bands-sheet.tsx:220, label htmlFor the input, since 0fa57f3) and about 10 checks type into it by that name; do not touch src/bands-sheet.tsx.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET2 D7 (C P2-6, M#5), D4 (M#1), re-read at your start head: src/band-page.tsx:103-108 (failed() sends an unknown reason to setError) and :529-536 (no band and no cache renders Loading); a malformed id fails BAND_ID at worker/room-members.ts:15,210 with 400 bad-request, which reaches setError plus Loading (that is D7); a well-formed missing id answers 404 no-band and already goes through gone() at :105; :105 gone(not-a-member) fires when the read lands after sign-out. First find which reason the Worker answers for an unknown band id (worker/room-members.ts:287).
NEEDS TERRY: none.
Decisions locked (planning grill): none needed (Terry go, Dec 13 1:01 AM ET, pt1718u).
Context budget: 200K
Changes: band page error state gains Back to bands and Try again buttons; selectors and tab markup unchanged.

# band-page-dead-ends: report

Branch `cook/band-page-dead-ends`, worktree `wt-mls-band-page-dead-ends`, base `origin/mls-int-20261113` = 2a4f8e8. Laptop cook (Windows, Edge as `CHROME`). Nothing pushed, deployed or run against Live; no `wrangler` CLI. The checks start the Worker in-process through the shared `scripts/api-session.ts` `startApi` (wrangler's local `unstable_startWorker`), as every Worker check does.

The brief's first line asks for the pstack:poteto-mode skill. The Skill tool refused it ("disable-model-invocation", user-invoke only), so I worked the brief directly.

## What the Worker answers (found first)

| Band link | `POST /api/bands/open` answers | Where |
|---|---|---|
| malformed id (`abc`, 200 chars, any id not `band_` plus 22 of `[A-Za-z0-9_-]`) | `400 bad-request` | `bandIdIn` at worker/room-members.ts:210-213 (`BAND_ID` :15), before `signedIn` |
| well-formed id, no band | `404 no-band` | `inRoom` worker/room-members.ts:56, status from `ROOM_REFUSALS` worker/refused.ts |
| a band this account is not in | `403 not-a-member` | `guestIn` worker/room-guest.ts:103 |

The hash router (src/route.ts:51-73) gives every one of the brief's shapes to the band page: `#/band/abc`, `#/band/<200 chars>`, `#/band/abc/` (the trailing slash is dropped) and `#/band/abc?x=1` (the query is read for `s` only). No Worker route or reason changed.

## What changed

Commit 1, e6c758e: `scripts/check-band-dead-ends.ts` and its package.json line (`check:band-dead-ends`, `tsc -p worker &&` first, as the other Worker checks).
Commit 2, dec5c03: `src/band-page.tsx` only.
Commit 3, 0a12b13: the late-answer guard kept in `failed()` only. The check's sign-out case sends the band read only after Sign out, so the old screen really gets a late `not-a-member` (M4 survived without that). Lint: the new effect names its deps; the check and the runner are formatted with prettier.

- D7, the malformed link. `loaded()` (the catcher of the page's own band reads) turns `400 bad-request` into a `dead` state. The page then shows only "This band isn't there any more." (`MESSAGES["no-band"]`, the words a gone band already gets) and a Back to bands button (`location.replace("#/bands")`). Today it showed "Something went wrong. Try again." over Loading for good.
- The 500 case. `unreachable()` already counts a 5xx as no signal, so the page showed the header and the offline words with no way to read again. A page with no band now has a Try again button under the section. It reads the band again, and the library and gigs if they are missing. A refusal with nothing on the phone (the old Loading-for-good branch with an error set) now shows its words with Try again and Back to bands instead of Loading.
- D4, the false toast. It reproduces with PREVIEW_OPEN_ACCESS=1: Sign out on a band page, and `usePreviewEntry` (src/account.tsx:93) enters a new preview account on the same route. The band page mounts again for that account, `/api/bands/open` answers `403 not-a-member`, and `gone()` lands on Bands with "You're not in this band any more." Two guards:
  1. `alive`: once the screen is gone, `failed()` does nothing. That is the one door to the toast, `onSignedOut()`, the data clear in `gone()` and the error words, so a late answer cannot toast, sign the next account out or clear data. A late `setDead`/`setCached` on a gone screen changes nothing. A first round had the same guard in `gone()` and `loaded()` too; those copies hid each other and mutation M4 survived, so they went in 0a12b13.
  2. `stranger`: a module-level `lastShown` remembers the band page this phone last showed and to whom. A page that opens on the same band for a different account just after (Sign out, preview entry, account switch) lands on Bands with no words on `not-a-member`.

  The same account keeps the words, so check:ux-band-page "a removed member gets the not-a-member word and lands on Bands" is unchanged. Without PREVIEW_OPEN_ACCESS the toast never showed: the page goes to "Sign in to see your bands." The check covers both.
- Unchanged: a well-formed missing id (`404 no-band`) still goes through `gone()` to Bands with its notice. A read with no answer still shows the header and the offline words (Try again is added under them). Selectors, `data-band`/`data-view`, the role=tab markup, the Members rows and `src/bands-model.ts` are untouched. No CSS: the buttons use the existing `account-secondary` class, so theme tokens only.
Commit 4, 943f2d9: the optional SHOTS pass starts from its own signed-up player. It had timed out waiting on a preview entry; the four cases passed in that run.

## D4: reproduced, not dropped

The toast reproduces under the in-process local Worker with PREVIEW_OPEN_ACCESS=1. On base 2a4f8e8 the check saw `["You're not in this band any more."]` at `#/bands` right after Sign out (log `20261213-092910-293137-red-base.log`). Without PREVIEW_OPEN_ACCESS it does not reproduce: the band link goes to "Sign in to see your bands." The case runs both, and the second half proves the signed-out visitor is not trapped.

## Required test cases

| Case | Red on base | Green on head 943f2d9 |
|---|---|---|
| malformed band id: `#/band/abc`, `#/band/band_xxx…` (200 chars), `#/band/abc/`, `#/band/abc?x=1`, `#/band/<200 chars>/?s=songs&utm=chat`. Each is checked against the Worker's real 400 bad-request first, then Back to bands goes to `#/bands`. A well-formed missing id is checked against the 404 no-band, then lands on Bands with the notice. | FAIL: "Something went wrong. Try again.Loading…" | ok ×3 |
| 500 try again: `/api/bands/open` answers 500. The case checks for Try again, the error words, no Loading, not the gone page and still on the band, then taps Try again and the Members list reads. | FAIL: offline words, no Try again | ok ×3 |
| sign out mid-read: the library and gigs answer late, the band read goes out only after Sign out. With PREVIEW_OPEN_ACCESS=1: no "not in this band" or "You left" words, and the phone is a new preview account. Without it: no words, signed out, and the band link asks to sign in. | FAIL: "You're not in this band any more." | ok ×3 |
| never answers: `/api/bands/open` held until the read gives up. The case checks for the header, the offline words, not the gone page, no raw words and still on the band. | ok (keep-as-is guard; bite by M5) | ok ×3 |

Commit 1 (e6c758e) was red by name on these three cases. The final check (943f2d9) was run again against the base `src/band-page.tsx`: the same three are red, `exit=1` (`20261213-095549-294460-red-base-final.log`). Three green runs in a row on 943f2d9: `exit=0` each (`final2-green-1/2/3`). check-import-setlist.ts is unedited (`git diff origin/mls-int-20261113 HEAD -- scripts/check-import-setlist.ts` is empty), and its line 1134 case "the band page whose /api/bands/open never answers" is `ok` (log `watch-import-setlist`).

## Bite proof (mutations of the fix)

`node reports/band-page-dead-ends/proof/mutate.mjs <M>` applies one mutation to src/band-page.tsx, runs check:band-dead-ends, and restores the file byte for byte (each run printed `restored byte for byte: true`). The runs were made on 0a12b13. 943f2d9 changed only the check's SHOTS pass, which these runs skip.

| Mutation | What it does | Case it turns red | Log |
|---|---|---|---|
| M1 | 400 bad-request no longer marks the link dead | malformed band id | final-mutate-M1 |
| M2 | no Try again on a page with no band | 500 try again | final-mutate-M2 |
| M3 | an account that only just arrived gets the not-a-member words | sign out mid-read | final-mutate-M3 |
| M4 | a late answer reaches `failed()` on a gone page | sign out mid-read | final-mutate-M4 |
| M5 | a read with no answer counts as a dead link | never answers | final-mutate-M5 |
| M6 | the dead-link page has no Back to bands | malformed band id | final-mutate-M6 |

Each mutation turned only its own case red; the other three stayed `ok`.

## Watch checks (from the brief's check map), head 943f2d9 or the same src

All `exit=0`: check:import-setlist, check:ux-band-page ("a removed member gets the not-a-member word and lands on Bands" ok, so the same-account words are kept), check:bands, check:ux-preview-entry, check:guest, check:hold-members, check:join-links, check:band-settings. Logs are `watch-<name>` in the tool-logs folder. No other check ran. The brief's MAY-RE-PIN list is empty, and no check needed a re-pin.

Rule flips: none. REPIN-NEEDED: none.

## Screens

The SHOTS pass of the check saved the dead-link page and the Try again page at 360, 390, 768, 1024 and 1280 px, light (`data-theme=day`) and dark (`stage`): 20 PNGs in `C:\Users\order\cooks\reports\band-page-dead-ends\shots\`, outside the repo. Each passed "page no wider than the screen". I looked at dead-link-360-day and try-again-1280-stage: plain words, one full-width button, the existing `account-secondary` look, no overflow. Only theme tokens are used, since no CSS was added.

## EDGE-CASES

No row in cooks/EDGE-CASES.md covers deep links or a signed-out visitor never trapped. Two ready-to-paste rows are in `reports/band-page-dead-ends/EDGE-CASES-row.md`, because cooks/EDGE-CASES.md is outside this cook's jail:
- EC-161: a deep link with a malformed id; 5xx gets Try again; no answer keeps the offline words.
- EC-162: answers after Sign out, and a preview or switched account on the same page.

The first pass named them EC-157 and EC-158. Other cooks have taken both since, so fix pass 1 renumbered them. EC-160 was the highest number taken at 10:40 on Dec 13 2026, so re-check before pasting.

## Lint

package.json has no `lint` script, so condition (2) has nothing to run. `npm run lint:report` (always exits 0) prints `lint: 1 errors, 6 warnings; format: 2 files differ` for the changed files. All of it is pre-existing:
- ESLint on src/band-page.tsx gives the same 1 error and 6 warnings at the base (a sorted diff of the findings is empty).
- Prettier flags package.json and src/band-page.tsx; both already fail `prettier --check` at the base (exit 1 each).

The new check and the mutation runner are eslint and prettier clean. Branch delta: zero new findings.

## Notes

- Commit 1 holds the check as first written; later commits changed the check (prettier, the late band read, the SHOTS setup). The final check was re-proved red on the base src, as above.
- Files changed against origin/mls-int-20261113: package.json (one line), scripts/check-band-dead-ends.ts, src/band-page.tsx, and this folder (REPORT.md, FIX-PROOF.txt, EDGE-CASES-row.md, proof/mutate.mjs). src/bands-model.ts needed no change.
- No CLAUDE.md conflicts with the brief came up. "Never run wrangler" is honored as no CLI: the checks start the Worker in-process through `startApi`, as every Worker check does.

## Self-check fix pass 1 (Dec 13 2026)

The verify said FAIL with two P2 findings. Both are fixed or pinned in one commit on top of c980796. The Skill tool loaded pstack:poteto-mode this time, through the runner's slash command.

**P2-1, `stranger` held for the whole mount (src/band-page.tsx:101,126).** On a shared phone, Jon opens band X and signs out, then Kim, a real member of X, opens X with no reload. Kim's page starts as a stranger, since the page last showed X to Jon. When an admin removed Kim, the next gig read answered 403 not-a-member, `gone("")` ran, and Kim landed on Bands with no words. The fix is one line in `reread()`: the band read that answers proves this account is in the band, so it sets `stranger.current = false`. Every later not-a-member is a real removal and says "You're not in this band any more." The preview stranger in "sign out mid-read" never gets a band read, so it still lands with no words.
- New case: check:band-dead-ends "removed after a shared-phone switch". The admin is a password player on the Worker. Jon signs up in the browser, joins and opens X, then signs out from Settings. Kim signs up from Songs (a fresh virtual authenticator, as check:ux-invite-links does, with no reload, so the module state stays), joins X and opens it. The admin removes Kim, and a `visibilitychange` makes the page read its gigs. The case wants Bands and the not-a-member words.
- Red on c980796: `FAIL ... Kim sees "You're not in this band any more." (seen [])`, exit=1 (log `20261213-102651-295492-red-head-3.log`). The two runs before it were red on test setup (Kim's passkey create on the shared authenticator), not on the bug, and that is why the fresh authenticator was added.
- Mutation M7 drops the new line, and the case goes red again.

**P2-2, the no-band, no-cache refusal branch had no test (src/band-page.tsx:585).** The branch already shipped in dec5c03, so there was no code to fix, only a missing pin. New case: check:band-dead-ends "busy with nothing held". `/api/bands/open` answers `429 busy` while the library and gigs read normally, so the page has no band and nothing cached. The case wants Try again and Back to bands, the refusal's words in `.account-error`, no Loading, no gone page, no band header and the hash still on the band. Then Try again reads the band and Back to bands leaves. The case is green on c980796 as well, since the behavior was there. Mutation M8 puts back `{loading}` in that branch, and the case goes red.

**Nits, not changed.**
- P3 `key={me}` on BandScreen: not added. Pre-existing pattern, and no case can drive an account switch with no signed-out render in between, so the change would ship untested. The case above covers the real shared-phone path, which goes through the signed-out render.
- P3 `loaded()` with no `alive` check: unchanged, harmless on a gone screen, as stated above.
- P3 SHOTS-only layout: the width and theme pass stays opt-in. It needs 20 screenshots and adds minutes, and the brief does not ask for it in the plain run.

Proof on 1284d2c, logs in `C:UsersordercooksunsMy-Lead-Sheet_mlsb-ux-band-page-dead-ends-self-fix1_20261213-101958	ool-logs`: the check passed 3 runs in a row, exit=0, with 6 ok lines each (fix1-green-1/2/3). M7 turned only "removed after a shared-phone switch" red, and M8 turned only "busy with nothing held" red. M3 still turns "sign out mid-read" red, so the preview stranger guard holds with the new line. Each run printed `restored byte for byte: true`. Watch check:ux-band-page passed with exit=0, so the same-account removed-member words are kept (fix1-watch-ux-band-page). No other check ran, per the runner rule.

check:band-dead-ends now loads PASSWORD_PEPPER into both local Workers (for the password admin). That is the check-only pepper from scripts/app-page.ts, not a secret.

## EVIDENCE

Logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_band-page-dead-ends_20261213-092217\tool-logs\`.

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| malformed band link | check:band-dead-ends "malformed band id": ok ×3 on 943f2d9, red on base, M1 and M6 bite | PASS | 20261213-095648-294512-final2-green-1.log, -095743-294553-final2-green-2.log, -095838-294594-final2-green-3.log; red: 20261213-095549-294460-red-base-final.log |
| 500 offers Try again | check:band-dead-ends "500 try again": ok ×3, red on base, M2 bites | PASS | same three green logs; red-base-final; 20261213-094859-294234-final-mutate-M2.log |
| no false toast | check:band-dead-ends "sign out mid-read": ok ×3, red on base (toast reproduced with PREVIEW_OPEN_ACCESS=1), M3 and M4 bite | PASS | same three green logs; red-base-final; 20261213-095008-294269-final-mutate-M3.log, 20261213-095052-294300-final-mutate-M4.log |
| offline unchanged | check:band-dead-ends "never answers": ok ×3, M5 bites; check:import-setlist (file unedited) exit 0 | PASS | same three green logs; 20261213-095137-294331-final-mutate-M5.log; 20261213-095933-294637-watch-import-setlist.log |
| shared-phone removed member keeps the words (fix 1, P2-1) | check:band-dead-ends "removed after a shared-phone switch": red on c980796 (seen []), ok ×3 on 1284d2c, M7 bites | PASS | fix-1 logs in `C:UsersordercooksunsMy-Lead-Sheet_mlsb-ux-band-page-dead-ends-self-fix1_20261213-101958	ool-logs`: red 20261213-102651-295492-red-head-3.log; green 20261213-103029-295659-fix1-green-1.log, -103139-295690-fix1-green-2.log, -103243-295721-fix1-green-3.log; fix1-mutate-M7 |
| no-band refusal shows words, Try again, Back to bands (fix 1, P2-2) | check:band-dead-ends "busy with nothing held": ok on c980796 (the branch shipped untested) and ok ×3 on 1284d2c, M8 bites | PASS | same fix-1 folder: red-head-3 (ok there); the three fix1-green logs; fix1-mutate-M8 |
