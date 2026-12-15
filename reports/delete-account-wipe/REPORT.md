## HANDOFF
GOAL: Delete account also removes that account's songs, drafts and per-song settings from this phone.
DECIDED: Opus high, after signed-out-session-probe (same file; session-recover-notice is held and runs after this cook). deleteAccount (src/account.tsx:325): after the server confirms, wipe this account's local data with one new storage.ts export (its songs in leadSheetsLibraryV2, its leadSheetsLeftBy entry, its leadSheetsSetAside.<id> entry (storage.ts:28-29), its editor drafts and per-song settings), then sign out as today. Other accounts' songs on the phone stay. A failed delete wipes nothing.
REJECTED: wiping on plain sign-out (by design: hidden per account, V3-9); touching IndexedDB beyond clearPhone (already runs).
Ruled out: useAccount and the sign-out confirm; songs of other accounts.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET3 V3-9 (lane 1 N1, Claude B, board P2b): phone-db.ts:141-147 clears band IndexedDB only; storage.ts:11,27 (/workspace/groovist-qa-2026-12-14/VET3.md), re-read at your start head.
NEEDS TERRY: none. Terry go Dec 14 2026 6:32 AM ET (pt1867u, "fix the twelve that you verified").
Context budget: 200K. One slice; if it needs more, split it.
Changes: none visible; Delete account clears local data.

# delete-account-wipe — REPORT

Branch `cook/delete-account-wipe`, off `origin/mls-int-20261113` at 4d5afac. Laptop cook (Windows, Edge as `CHROME`).
Commits: e6b2896 (the new check, first, on the old code) and 4b48873 (the fix, plus coverage tallies in the check),
then this paperwork.

**poteto-mode:** the Skill tool refuses `pstack:poteto-mode` ("cannot be used with Skill tool due to
disable-model-invocation ... reserved for explicit user invocation"). Not replicated; the brief was worked as written.

**Source check at start head:** VET3.md lives on the Linux box (`/workspace/...`) and is not on this laptop, so it could not be re-read here.
The code at 4d5afac matches what it says: `clearPhone` (src/phone-db.ts:141) clears band IndexedDB only. Delete account
called `signedOutHere()` (src/account.tsx deleteAccount), whose sign-out runs `backupOff()` → `leave()` (src/backup.ts),
which only marks every value the account held as left by it. Its songs, drafts and settings stayed on the phone.

## What changed

- `src/storage.ts` — one new export, `forgetAccountHere(account)` (storage.ts:800-854), plus `backupKindOf` added to the
  existing backup-keys import. The account's values are decided by the phone's existing ownership rule, `leftByOthers`:
  - while the account is signed in (the backup state names it), it owns every backed-up value that no other account
    left here (exactly what `readLocal` sends to its backup);
  - otherwise, it owns what it left here and nobody changed since.

  Of those, it removes:
  - its own songs and setlists from `leadSheetsLibraryV2`, in one library write. A built-in song it edited goes back to
    the built-in.
  - its per-song settings (`leadSheetsScrollPercent.*`, `leadSheetsNotation.*`, `leadSheetsSongData.*`,
    `leadSheetsScrollVersions.*`).
  - its drafts and kept edits (`leadSheetsSongDraft.<ref>.<id>` and `leadSheetsEditDraft.<ref>.<id>`, the new-song draft
    included).
  - `leadSheetsSetAside.<id>`.
  - its marks in `leadSheetsLeftBy`.
  - its entries in `leadSheetsSongTextSize` and `leadSheetsPersonal`.
  - while signed in, `leadSheetsBackupV2`. With no backup state, the `backupOff()` that the sign-out runs next has no
    account to `leave()`, so it marks nothing as the deleted account's. And a sync still on its way finds `stillOn`
    false, so it writes nothing back.
- `src/account.tsx` — `deleteAccount` only: after `await api("/api/me/delete", ...)` resolves, `forgetAccountHere(account.userId)`,
  then `signedOutHere()` as before (account.tsx:353-359), plus the import line (account.tsx:22). A refused or failed delete
  throws before the wipe, so it clears nothing.
- `scripts/check-delete-account-wipe.ts` (new) and one `package.json` line (`check:delete-account-wipe`).
- `src/editor-draft.ts` untouched: drafts are cleared by key inside the storage export, so no helper was needed.

Judgment calls (QUESTIONS if they are wrong):
1. **Phone-wide settings stay.** The deleted account's marks on `leadSheetsTextScale` and `leadSheetsKeepAwake` are
   dropped, but the values stay. They are the phone's display settings, and the brief names songs, drafts and per-song
   settings.
2. **Setlists and Settings defaults go too.** The account's own setlists are in `leadSheetsLibraryV2` like its songs,
   and `leadSheetsPersonal[<id>]` is keyed by the deleted id, so nothing could ever read either again.
3. **Unowned values go too.** Values written signed out, before this account signed in, are part of its backup while it
   is signed in, so they go as well. This is the phone's existing rule ("songs with no owner mark go to the first
   account").
4. **Out of scope, left as is:** `leadSheetsGigDraft.<id>.<gigId>` (src/gig-plan-model.ts:177-178) is also keyed by
   account. It is gig/band data in a file this brief does not own. If Delete account should clear it, it needs its own
   small brief.

Visible change: none (no new words, buttons or layout), so the 44 px / 360 px / light-dark rules have nothing to apply to.

## Cases (scripts/check-delete-account-wipe.ts)

The browser cases run the real app in headless Edge against a real Worker (Miniflare, `MY_SONGS_PER_ACCOUNT` read from
worker/wrangler.jsonc env test). Each account signs up with Face ID in the Account sheet. Its songs, setlist, built-in
edit, drafts and settings are written with the app's own modules over a copy of the page's localStorage, then put back
before a reload. Delete is tapped in the Account sheet (Delete account → type DELETE → Delete).

| Case | What it proves |
|---|---|
| wipes A | Bea left songs on the phone; Ana signs up, adds songs, then deletes. Afterwards none of these remain: her songs, setlist and built-in edit in leadSheetsLibraryV2; her drafts, kept edits and new-song draft; her per-song settings; her set-aside entry; her leftBy marks; her text sizes and defaults; the backup state; the sign-in mark. My Songs no longer lists her song. |
| keeps B | Bea's songs, drafts, settings, set-aside entry and leftBy marks are byte-identical before and after Ana's delete, and so is the signed-out player's draft. Bea signs back in (the app's backupOn): she sees her 2 songs, built-in edit and set-aside song, her draft and setting, and none of Ana's. |
| delete fails | Dee's Delete first gets a server error (the API is swapped for a server answering 500), then no network (CDP offline). After each, the sheet stays on Delete account, the phone is still signed in to Dee with backup on, and none of Dee's values changed. Each refusal is counted as an actual `/api/me/delete` request. Delete again with the network back wipes Dee, and Bea's values are still intact. |
| sign-out | Eve signs out (no delete). Her songs, setlist, drafts, settings, text sizes and defaults all stay, her rows are marked as left by Eve, and signed out, My Songs does not list her song: hidden, as today. |
| lost reply (fix pass 1) | Fay's Delete is carried out but its answer is lost; Delete again, told signed-out, still leaves nothing of hers and keeps Bea's. Gus's session ends elsewhere before Delete; signed-out with no lost answer before it keeps all his values. See "Fix pass 1". |
| seeded loop | 500 seeded random phones: 3 accounts plus signed-out use, random sign-ins and sign-outs, adds, edits (built-in songs too), removals, setlists, per-song settings, drafts, text sizes, defaults and text scale. 80% end with Ana signed in, 20% with her only having left songs. The check keeps its own ownership model (last changer owns; a signed-out change goes to the next account that signs out; a signed-in account owns the unowned) and compares the wipe against it. Exactly Ana's values go; every other backed-up value, draft, leftBy mark, set-aside entry, text size and default is unchanged; and the sign-out after it marks nothing as Ana's. A failure prints `seed <n>` and `SEED=<n>` reruns it. Coverage printed each run: `{"anaValues":2147,"otherValues":3441,"mixedPhones":235,"leftOnly":49,"anaDrafts":219}`. |

## Bite proof per case

**Old code, by name.** The final check against the old `src/storage.ts` and `src/account.tsx` (restored from
origin/mls-int-20261113 in place, then restored back): `exit=1`, log
`C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/20261214-210157-486095-red-old-final.log`

```
FAIL wipes A: leadSheetsLibraryV2 no longer holds Anwipe's songs, setlist or built-in edit
ok   keeps B
FAIL delete fails: leadSheetsLibraryV2 no longer holds Deretry's songs, setlist or built-in edit
ok   sign-out
FAIL seeded loop: 500 random phones, the wipe removes exactly Ana's: seed 1: src/storage.ts has no forgetAccountHere export (rerun: SEED=1)
check:delete-account-wipe: 3 failed
```

The first-committed check (e6b2896) gave the same three FAIL lines on the old code
(`.../tool-logs/20261214-205442-485929-red-old.log`, exit=1).

"keeps B" and "sign-out" are guards. The old code wipes nothing, so it keeps B and keeps a signed-out account's songs by
construction, and these two cannot be red on it. The failure half of "delete fails" is the same kind of guard; its
Delete-again half is what is red above. The bite for all three comes from mutating the fix: `reports/delete-account-wipe/mutate.mjs`
(one rule broken per mutant, file restored from memory). Results are in the next section.

Mutation run: `node reports/delete-account-wipe/mutate.mjs`, q exit=0, log `C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/20261214-210856-486342-mutate.log`, copied to `reports/delete-account-wipe/mutate-results.txt`. 9 of 9 mutants killed (14 KILLED case runs, 1 SURVIVED case run). src was clean afterwards (`git status --porcelain --untracked-files=no` empty).

| Mutant | Rule broken | Killed by |
|---|---|---|
| M1 | wipe every account's values | keeps B ("Bea's songs, drafts, settings and marks are as she left them"), seeded (seed 1) |
| M2 | wipe before the server answers | delete fails ("after a server error Dee's backup is still on") |
| M3 | wipe on plain Sign out too | sign-out ("Eve's songs and setlist stay in leadSheetsLibraryV2") |
| M4 | keep the account's drafts | wipes A, seeded (seed 4) |
| M5 | keep its set-aside entry | wipes A, seeded (seed 4) |
| M6 | keep its leadSheetsLeftBy marks | seeded (seed 15) |
| M7 | keep the backup state | seeded (seed 1). Survives the browser "wipes A" case: there the sign-out right after the wipe drops the backup state anyway, so only the direct storage check sees it |
| M8 | keep its songs and setlists | wipes A, seeded (seed 2) |
| M9 | keep its text sizes and defaults | wipes A, seeded (seed 4) |

## Runs (through q)

| Run | Exit | Log |
|---|---|---|
| check:delete-account-wipe on old src (final check) | 1 (3 FAIL by name) | C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/20261214-210157-486095-red-old-final.log |
| check:delete-account-wipe green 1 | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/20261214-205930-486029-green-1.log |
| check:delete-account-wipe green 2 | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/20261214-210233-486129-green-2.log |
| check:delete-account-wipe green 3 | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/20261214-210429-486199-green-3.log |
| npm run build | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/20261214-210132-486058-build.log |
| check:account | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/20261214-210625-486249-check-account.log |
| check:account-library | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/20261214-210635-486278-check-account-library.log |
| check:my-songs-per-account | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/20261214-210809-486308-check-my-songs-per-account.log |
| mutate.mjs M1-M9 | 0 (9/9 killed) | C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/20261214-210856-486342-mutate.log |
| s1: check:delete-account-wipe (before lint cleanup) | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/20261214-211431-486566-green-s1.log |
| s1: check:delete-account-wipe after lint cleanup, run 1 | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/20261214-211803-486815-lintfix-green-1.log |
| s1: same, run 2 | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/20261214-211959-486845-lintfix-green-2.log |
| s1: same, run 3 | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/20261214-212155-486875-lintfix-green-3.log |
| s1: mutate.mjs M1-M9 after lint cleanup | 0 (9/9 killed, same 14 KILLED / 1 SURVIVED as before) | C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/20261214-212357-486913-mutate-s1.log |
| s1: npm run lint:report | 0, "lint: 12 errors, 7 warnings; format: 3 files differ" | C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/ (lint-report-s1), detail in .verify-logs/lint.log |

### Session 1 lint cleanup (no behavior change)

The first `lint:report` (s1) found 9 errors in the new check (unused `ref`/`id` destructures, one `let` → `const`)
and prettier drift in the check and mutate.mjs. Fixed in those two branch-new files only: one `withoutIds` helper,
`const store`, prettier. All 5 cases and all 9 mutants still give the same results (rows above). The 12 errors and 7
warnings left are all in src/storage.ts (11) and src/account.tsx (1 error, 7 warnings), the same counts eslint gives on
those files at origin/mls-int-20261113. package.json, src/account.tsx and src/storage.ts already fail prettier at
base. So the branch adds zero lint or format findings.

## Fix pass 1 (self-verify finding P2, CLASS=state-machine)

**Finding.** The server deletes the account but its answer is lost (socket cut after the Worker answered 200). The sheet
stays on Delete with "Can't reach the server". Delete again gets 401 `signed-out`; `run`'s catch only calls
`signedOutHere()`, so App's `backupOff` → `leave()` marks the deleted account's values as left by a dead id and they stay.

**Data shape.** One fact the sheet did not keep: "a Delete went out and got no answer". `ApiError.status === 0` is
exactly "no answer" (`api()` in src/sign-in-methods.ts gives status 0 only when `fetch` itself threw).

**Fix** (src/account.tsx, `deleteAccount` only): a `deleteUnanswered` ref, set when a Delete gets no answer. A later
`signed-out` answer to Delete with that ref set means the earlier Delete went through, so it takes the success path:
`forgetAccountHere(account.userId)`, then `signedOutHere()`, with no error shown. A `signed-out` with no unanswered
Delete before it is thrown as before (sign out, keep the songs hidden): the session may simply have ended elsewhere
while the account still exists, and wiping then would lose a live account's phone data. If the app's own sync notices
the 401 first and runs `backupOff` → `leave()`, the wipe still finds the values through their leftBy marks
(`forgetAccountHere` signed-out branch), so either order converges. **Wrong, see Fix pass 2:** the wipe read the id
from `account`, which that same 401 had already nulled, so it never ran in that order.

**New case "lost reply"** (check commits ea6170a, 1d47ce2, before the fix):
- Fay: a page-side `fetch` wrapper lets the Delete reach the Worker, which deletes her, then throws as a cut socket
  would. The sheet must stay on Delete. Delete again (told `signed-out`) must leave nothing of hers (`assertWiped`),
  My Songs must not list her song, and Bea's values must be unchanged.
- Gus: his session is ended on the server (`POST /api/auth/sign-out` from the page) right before he taps Delete. With
  no unanswered Delete before it, his songs, setlist, drafts, settings and defaults must all stay.
- 1d47ce2 gives Fay and Gus a fresh virtual authenticator: the page's authenticator holds three passkeys, so a fourth
  Face ID sign-up was refused (`NotAllowedError`) before the case reached the delete.

**Red on the current head** (1d47ce2, src unchanged from e914b0f): `q -l red-lost-reply-head`, exit=1,
`C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-delete-account-wipe-self-fix1_20261214-213641/tool-logs/20261214-214304-488135-red-lost-reply-head.log`

```
FAIL lost reply: leadSheetsLibraryV2 no longer holds Falost's songs, setlist or built-in edit
check:delete-account-wipe: 1 failed
```

The Gus half is a guard the old code keeps by construction. Mutants pin both halves: M10 (wipe on any `signed-out`) must
be killed by the Gus half and M11 (never note the unanswered Delete) by the Fay half. M2 now moves the wipe before the
`try` (same rule as before: wipe before the server answers).

**Nits, not fixed (P3):**
- Second phone still signed in to the deleted account: it learns from `/api/me` 401 and only hides. Pre-existing, and
  the brief scopes the wipe to this phone.
- Lost answer, then the sheet closed instead of Delete again: the ref lives in the sheet, so the data stays hidden like
  the second-phone case. Covering it needs a persisted "delete pending" mark, which is outside `deleteAccount`.
- `forgetAccountHere` returning false (a refused localStorage write) is still not shown. No words for it exist and the
  brief allows no visible change.
- A second tab with an unsaved editor: not probed (verifier's guess).

Mutation (fix pass 1): M2 killed by "delete fails" ("after a server error Dee's backup is still on"); M10 killed by
"lost reply" ("Gus's songs and setlist stay in leadSheetsLibraryV2"); M11 killed by "lost reply" ("leadSheetsLibraryV2
no longer holds Falost's songs, setlist or built-in edit"). src clean afterwards. Results appended to mutate-results.txt.

The case commits: ea6170a (case), 1d47ce2 (fresh authenticator), then the fix b18a6c1, then 37b42dd (Fay and Gus on their
own seed songs). Red was re-proven with the final case against the pre-fix account.tsx (first row below).

### Runs (fix pass 1)

| Run | Exit | Log |
|---|---|---|
| lost reply on head 1d47ce2 (before the fix) | 1 | C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-delete-account-wipe-self-fix1_20261214-213641/tool-logs/20261214-214304-488135-red-lost-reply-head.log |
| lost reply on old account.tsx (from 1d47ce2, restored in place) with the final case (37b42dd) | 1 | C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-delete-account-wipe-self-fix1_20261214-213641/tool-logs/20261214-214739-488313-fix1-red-old-account.log |
| lost reply on b18a6c1, before the seed fix: Fay's scroll on seed[4] equalled Eve's left value, so it stayed Eve's (test setup, fixed in 37b42dd) | 1 | C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-delete-account-wipe-self-fix1_20261214-213641/tool-logs/20261214-214549-488214-fix1-lost-reply-green.log |
| lost reply at 37b42dd | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-delete-account-wipe-self-fix1_20261214-213641/tool-logs/20261214-214657-488281-fix1-lost-reply-green2.log |
| npm run build | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-delete-account-wipe-self-fix1_20261214-213641/tool-logs/20261214-214630-488245-fix1-build.log |
| check:delete-account-wipe green 1 (all 6 cases) | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-delete-account-wipe-self-fix1_20261214-213641/tool-logs/20261214-214825-488347-fix1-green-1.log |
| check:delete-account-wipe green 2 | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-delete-account-wipe-self-fix1_20261214-213641/tool-logs/20261214-215037-488384-fix1-green-2.log |
| check:delete-account-wipe green 3 | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-delete-account-wipe-self-fix1_20261214-213641/tool-logs/20261214-215243-488413-fix1-green-3.log |
| check:account | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-delete-account-wipe-self-fix1_20261214-213641/tool-logs/20261214-215451-488442-fix1-check-account.log |
| check:account-library | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-delete-account-wipe-self-fix1_20261214-213641/tool-logs/20261214-215459-488471-fix1-check-account-library.log |
| check:my-songs-per-account | 0 | C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-delete-account-wipe-self-fix1_20261214-213641/tool-logs/20261214-215634-488501-fix1-check-my-songs-per-account.log |
| mutate.mjs M2 M10 M11 (the mutants on the changed lines; M1, M3-M9 patterns are untouched) | 0 (3/3 killed) | C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-delete-account-wipe-self-fix1_20261214-213641/tool-logs/20261214-215658-488532-fix1-mutate.log |

## Fix pass 2 (laptop verify of PR #257 at 1bc299d, P2 CLASS=state-machine)

**Reviewer's failing item, answered.**
- [x] P2 | CLASS=state-machine | src/account.tsx:370 | The lost-reply fix (fix pass 1) does not wipe when the app's own
  background sync sees the 401 before Delete is tapped again. **FIXED** in eefaa21, proven by check:delete-account-wipe
  case "lost sync" (added in 2d3743f): red at 1bc299d, green at eefaa21, and mutant M12 is killed by it.

**Finding.** After the lost answer, the app comes back to the front (`visibilitychange` → `runBackup` → `syncBackup`
→ 401). App runs `backupOff()` and `setAccount(null)` while the sheet stays on Delete. Delete again gets `signed-out`
with the unanswered-Delete flag set, but `deleteAccount` wiped only `if (account)`, and `account` was already null. The
deleted account's songs, setlist, built-in edit, drafts and settings stayed on the phone, hidden. The `useInbox` 401
path (src/chat.tsx:77) nulls `account` the same way, and the same fix covers it.

**Data shape.** The fact to keep is "which account the unanswered Delete was sent for", not just "a Delete went
unanswered". The ref is now `deleteUnansweredFor: useRef<string | null>`, set to `account.userId` when a Delete gets no
answer (status 0). A later `signed-out` answer wipes that id. The confirmed path still wipes `account.userId`. The id to
wipe after a lost answer has one owner, the ref, so nothing that nulls `account` can skip the wipe.
`forgetAccountHere`'s signed-out branch finds the values through the leftBy marks `backupOff` wrote for that id.

**New case "lost sync"** (2d3743f, committed before the fix): Hal signs up and gets songs. His Delete reaches the Worker
and the answer is lost. The page fires `visibilitychange`, the case waits until `leadSheetsBackupV2` is gone (the app's
sync was told signed-out), then he taps Delete again. The sheet must still be on Delete, nothing of Hal's may remain
(`assertWiped`), My Songs must not list his song, and Bea's values must be unchanged. This is the reviewer's probe
(probe-lost-sync.patch) made into its own named case.

**Red on the head** (1bc299d + the case, src unchanged), `q -l red-lost-sync`, exit=1:

```
ok   lost reply
FAIL lost sync: leadSheetsLibraryV2 no longer holds Halsync's songs, setlist or built-in edit
check:delete-account-wipe: 1 failed
```

**Green at eefaa21**, all 7 named results: `ok wipes A`, `ok keeps B`, `ok delete fails`, `ok sign-out`,
`ok lost reply`, `ok lost sync`, `ok seeded loop: 500 random phones`.

**Make it impossible.** Structure plus check: the id lives in the ref (`string | null`), and "lost sync" plus M12 (take
the id from `account` again, as fix pass 1 did) pin the order. M10 and M11 were rewritten for the new lines. M11 now
also runs "lost sync". FIX-PROOF.txt holds CHECK, CLASS and WHY.

**Nits from this verify, not fixed** (P3, outside "Exact failing items"): `deleteUnansweredFor` is still never reset, so
after an offline Delete that never reached the server, a later `signed-out` in the same open sheet still wipes the id
it holds (now always the account that Delete was sent for, never whoever is signed in by then). The
`forgetAccountHere` false return is still dropped. `leadSheetsGigDraft` is still left. The second tab is not probed. The
EVIDENCE log paths under C:/Users/order/ come from the Linux-side runs of earlier passes and are left as written. This
pass's logs are on this laptop.

### Runs (fix pass 2, this laptop, Chrome at C:/Program Files/Google/Chrome/Application/chrome.exe)

Logs under C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-delete-account-wipe-fix_20261214-231030/tool-logs/.

| Run | Exit | Log |
|---|---|---|
| "lost" cases on 1bc299d + the case (before the fix): lost reply ok, lost sync FAIL | 1 | 20261214-231145-1896-red-lost-sync.log |
| npm run build | 0 | 20261214-231322-316-build.log |
| check:delete-account-wipe (all cases) at the fix | 0 | 20261214-231343-345-green-wipe.log |
| check:account | 0 | 20261214-231746-980-account.log |
| check:account-library | 0 | 20261214-231759-1018-account-library.log |
| check:my-songs-per-account | 0 | 20261214-232132-1116-my-songs-per-account.log |
| mutate.mjs M2 M10 M11 M12 | 0 (4/4 killed, 5 KILLED case runs) | 20261214-232213-1678-fix2-mutate.log |

Not run, per the brief: the full suite and `npm run verify` (merge gate only). The auth-family check:account ran alone,
with no other check running. This laptop has no flock.

## Rule flips

None. No existing check was re-pinned (the MAY-RE-PIN list in briefs\delete-account-wipe.checks.md is empty, and no
briefed check went red).

## QUESTIONS

- See "Judgment calls" 1-4 above (phone-wide text scale kept; setlists and Settings defaults cleared; unowned values
  cleared while the account is signed in; gig-plan drafts left, as out of scope).
- `npm run lint` does not exist in package.json (only `lint:report`), so the lint condition does not apply.
  `lint:report` was run anyway: the branch adds no findings (see "Session 1 lint cleanup").
- poteto-mode: the Skill tool refused `pstack:poteto-mode` again in session 1 (user-invoke only).

## EDGE-CASES row (pending paste, also in reports/delete-account-wipe/EDGE-CASES-row.md)

See EDGE-CASES-row.md (EC-232: the highest id in cooks/EDGE-CASES.md plus every pending row file was EC-231 at writing).

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| delete wipes own data | check:delete-account-wipe "wipes A": red on old code, green 3 runs; M4, M5, M8, M9 killed | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/20261214-212155-486875-lintfix-green-3.log |
| others kept | check:delete-account-wipe "keeps B": green 3 runs; M1 killed | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/20261214-212155-486875-lintfix-green-3.log |
| failed delete safe | check:delete-account-wipe "delete fails": red on old code (Delete-again half), green 3 runs; M2 killed | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_delete-account-wipe_20261214-204508/tool-logs/20261214-212155-486875-lintfix-green-3.log |
| lost answer, Delete again still wipes (fix pass 1) | check:delete-account-wipe "lost reply": red on pre-fix account.tsx, green 3 runs; M10, M11 killed | PASS | C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-delete-account-wipe-self-fix1_20261214-213641/tool-logs/20261214-215243-488413-fix1-green-3.log |
| lost answer, app sync told signed-out first, Delete again still wipes (fix pass 2) | check:delete-account-wipe "lost sync": red at 1bc299d, green at eefaa21; M11, M12 killed | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-delete-account-wipe-fix_20261214-231030/tool-logs/20261214-231343-345-green-wipe.log |
