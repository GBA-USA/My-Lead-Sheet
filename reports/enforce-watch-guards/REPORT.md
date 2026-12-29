## HANDOFF
GOAL: Make the three watch-only rows in scripts/check-one-copy.ts block, and resolve the leftover unregistered scripts/check-usage-limits.ts, with no coverage loss and no product behavior change.
DECIDED: Terry t2717u (Dec 29, 2026, 5:02 PM ET) approved enforcing the repeat-mistake guards. Base mls-int-20261113 at 61e1b8b8, branch cook/enforce-watch-guards. The three WATCH rows are W1 (unguarded import.meta.env read, EC-67), W2 (scripts/check-<name>.ts with no check:<name>, EC-79) and src-imports-worker (reports/aie-repeat-miss-rows, reports/aie-import-wall). They were watch-only for one batch and stayed watch-only. A hit must now print FAIL and make check:one-copy exit 1. Keep ONE_COPY_WATCH=0 and IMPORT_WALL_WATCH=0 as off switches that skip those rows.
scripts/check-usage-limits.ts is the only unregistered check script today. Its four cases are "per-account and global limits refuse busy", "paused refuses sockets and backup, keeps data", "daily counter; admin route needs token", and "paused room shows busy words". check:api covers only the capsFor default fallback. Move every case that no registered check already covers into a registered check, then delete scripts/check-usage-limits.ts. Register it as check:usage-limits only if moving would lose a case. If you register it, it must run on Linux CI and on Windows: it loads playwright-core from /tmp/pw, which other checks do not use. Do not drop a case.
Add at most 2 new blocking rows, and only for a mistake that repeated in recent Groovist history and has zero hits today, or that this cook cleans without changing product behavior. If none qualifies, add none and say why. Do not edit src/. Do not touch lint:report or make general lint blocking.
REJECTED: product behavior changes; new packages; editing src/; merging; pushing; deploying; weakening an existing row.
DONE MEANS: the three rows fail the check on a hit; check-usage-limits is gone or registered with every case still run by CI; check:one-copy, check:portable and build pass; reports/enforce-watch-guards/REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: 61e1b8b8; scripts/check-one-copy.ts watch block; scripts/check-usage-limits.ts.
NEEDS TERRY: none
Ruled out: src edits, because the pending final-review fix may need those files. Merge, because the Bands Live batch goes to Preview first.
Decisions locked (planning grill): none needed
Context budget: 200K

# enforce-watch-guards

A hit on any of the three rows now fails `check:one-copy`. The four usage-limit cases now run in `check:api`, and `scripts/check-usage-limits.ts` is gone. No file under `src/` or `worker/` changed, and neither did `package.json`.

**Known red on this laptop.** The full `check:api` passed in 1 of 4 runs at the final head. All three failures were one old assertion that compares two clocks. It fails at base too. The four moved cases passed in all four runs. See "The clock assertion".

## Guard rows

| Row | A planted hit before (77db4cbf) | A planted hit now |
|---|---|---|
| W1, unguarded `import.meta.env` read | `WATCH`, exit 0 | `FAIL`, exit 1 |
| W2, `scripts/check-<name>.ts` with no `check:<name>` | `WATCH`, exit 0 | `FAIL`, exit 1 |
| `src-imports-worker` | `WATCH`, exit 0 | `FAIL`, exit 1 |

- With no hit, each row prints `ok   no hit: ...`.
- `IMPORT_WALL_WATCH=0` skips the import wall and leaves W1 and W2 on.
- `ONE_COPY_WATCH=0` skips W1 and W2. It also skips the import wall, as it did before.
- A skipped row prints `skip ... (switched off)`, so a log shows that it did not run.
- The patterns did not change. The other rows print the same lines at base and head. A diff of the two logs shows only the three new `no hit` lines.

## Where each usage-limits case runs now

| Case, name unchanged | Registered check | Mutant that turns it red |
|---|---|---|
| per-account and global limits refuse busy | `check:api` | the global cap is never counted |
| paused refuses sockets and backup, keeps data | `check:api` | the admin pause is ignored; `RELAY_PAUSED` is ignored |
| daily counter; admin route needs token | `check:api` | the admin route takes any token; refusals are not counted |
| paused room shows busy words | `check:api` | the retry comes after 10 s; the words change |

No registered check covered any of the four in full, so all four moved. `check:api` already has a `package.json` line and a CI shard, so neither needed an edit. `npm run check:api -- "daily counter"` runs one case.

What differs from the old script:

- **Browser.** "paused room shows busy words" uses `scripts/chrome.ts`, as the other browser checks do. It no longer needs `playwright-core` in `/tmp/pw`. At base this case failed here with `Cannot find module 'playwright-core'`.
- **Counting retries.** That case counts the sockets the page opens. The old one counted upgrades at a private proxy. The assertions are the same: one ask, none before 30 s, a second at 30 s.
- **Screenshot.** The old case saved `busy-390.png` and asserted nothing on it. I dropped it.
- **One assertion added.** The old wrong token, `nope`, had the wrong length, so the token comparison was never tested. A wrong token of the right length must now get a 404 too.
- **More room in the minute.** The cap case must finish inside one clock minute. It now starts with at least 30 s left (was 20 s) and sends the later accounts' backups 20 at a time. Its working time here fell from about 23 s to about 16 s, one run each.
- **Case runner.** The old `check:api` body is now the first case, with its assertions unchanged. A failing case no longer stops the ones after it.

## The clock assertion

`check:api` has long asserted that the Room's `rx` and `tx` stamps fall between two `Date.now()` reads in Node. In the failing runs I printed, the Worker's stamp was 1, 5 and 8 ms later than Node's closing read, so the bracket failed.

| Interleaved run on this laptop | Failed |
|---|---|
| base `check:api` | 3 of 5 |
| head, the same case alone | 4 of 5 |

These samples are too small to compare the two rates. They do show that the failure exists without this change. I did not loosen the assertion, because the brief rejects weakening an existing row. I have no Linux run of this branch, so CI has yet to confirm it there.

## New blocking rows: none

| Candidate | Why not |
|---|---|
| Garbled text after a merge (EC-27, logged in two merges) | It hit `QUESTIONS.md` and `VERIFY.md`, never `src/`, `worker/` or `scripts/`. A row over the root logs would be red today on `QUESTIONS.md:1414` and `:2506`, and this cook does not own that file. |
| Repo root read as `.pathname` (EC-15) | `check:file-urls` already blocks it. |
| Untimed reads under a busy flag (EC-137, EC-139 to EC-141) | One line of text does not show whether a time limit wraps the call. |
| CRLF checkouts (EC-136, EC-151) | `split("\n")` is correct in most places, so a text pattern would flag good code. |
| One-PR scope pin left in a check (EC-215) | Logged once. |

## For the next cook

- `worker/usage-limits.ts:6` still names `check:usage-limits` in a comment. `worker/` was off limits here. It should say `check:api`.
- `scripts/ci-check-seconds.json` plans `check:api` at 3 s. It now takes roughly 25 to 65 s here, depending on the wait for a fresh minute. I left the number alone because the brief allows a shard edit only for a new `check:` line. The CI limit is 480 s.
- Do not run `check:one-copy` while a check in the same worktree has a Worker up. Wrangler writes a temp bundle under `worker/.wrangler`, and the old "reachable from an app entry point" row fails on it. That happened once here and passed on a run alone. `scripts/verify.sh` was not run.

## Skills and skipped steps

- Loaded: `pstack:poteto-mode`, its refactoring playbook, the Claude Code adapter, `unslop`, `no-comments`, and four principles.
- **Laziness protocol.** The cases reuse `Peer`, `api-session.ts` and `chrome.ts`, so the old script's proxy and second socket class are gone.
- **Prove it works.** Every guard row and every moved case has a planted failure.
- **Test behavior, not implementation.** A surviving mutant led to the added token assertion.
- **Encode lessons in structure.** Rows that only printed a warning now block.
- Skipped in Claude Code: the `no-comments` reviewer. This session has no Agent tool. `/deslop` was not run either.
- `context/INDEX.md` is not in the worktree. I read `cooks/context/INDEX.md`.

## EVIDENCE

Logs are in `C:/Users/order/cooks/runs/My-Lead-Sheet_enforce-watch-guards_20261229-170721/tool-logs/`. Final rows ran at 7b685e6d. Only this report and FIX-PROOF.txt came after it.

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| Before the change, a planted hit does not fail | `node reports/enforce-watch-guards/proof/guards-proof.mjs` at 77db4cbf: exit 1, 7 expectations failed | PASS | `20261229-171119-1604-guards-proof-base.log` |
| Each row prints FAIL and exits 1 on a hit, then exits 0 with the plant removed | same script at head: exit 0, all expectations met | PASS | `20261229-172144-1175-final-guards-proof.log` |
| `ONE_COPY_WATCH=0` skips W1 and W2; `IMPORT_WALL_WATCH=0` skips the import wall | same run | PASS | `20261229-172144-1175-final-guards-proof.log` |
| Existing rows unchanged, clean tree passes | `npm run check:one-copy`: exit 0; diff against the base log adds only the three `no hit` lines | PASS | `20261229-172144-1173-final-one-copy.log`, `20261229-170827-1621-baseline-one-copy.log` |
| The four moved cases pass in a registered check | `npm run check:api`: all four `ok` in 4 of 4 runs; run 4 exit 0 | PASS | `20261229-172424-1561-final-check-api-4.log` |
| Each moved case can fail | `node reports/enforce-watch-guards/proof/usage-bites.mjs`: exit 0, 7 of 7 mutants red | PASS | `20261229-172154-1343-final-usage-bites.log` |
| Full `check:api` is reliably green on this laptop | runs 1 to 3 exit 1, run 4 exit 0; only the old clock assertion failed | FAIL, also fails at base | `20261229-172228-1379-final-check-api-1.log`, `20261229-172321-1435-final-check-api-2.log`, `20261229-172347-1515-final-check-api-3.log` |
| Full `check:api` is green on Linux CI | not run; this cook may not push | UNPROVEN | none |
| Portable | `npm run check:portable`: exit 0 | PASS | `20261229-172144-1174-final-portable.log` |
| Build | `npm run build`: exit 0 | PASS | `20261229-172144-1176-final-build.log` |
| Check names and CI shard plan still hold | `npm run check:check-names`, `npm run check:ci-shard`: exit 0 each | PASS | `20261229-172144-1179-final-check-names.log`, `20261229-172144-1183-final-ci-shard.log` |
