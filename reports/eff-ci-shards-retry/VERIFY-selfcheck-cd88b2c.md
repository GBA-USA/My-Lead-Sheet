VERDICT: PASS
Judge: in-cook self-check (Opus, tier deep), ux-eff-ci-shards-retry at cd88b2c10182b568e824d75b0a8b36636d5e2b19, base origin/mls-int-20261113.
Brief: cooks/briefs/BRIEF-eff-ci-shards-retry.md. Diff: scripts/verify.sh, scripts/ci-shard.mjs, scripts/ci-check-seconds.json, scripts/ci-check-seconds.old.json (sidecar the brief allows), reports/eff-ci-shards-retry/.
Hands-on (riskiest path = "inventing timings"): gh run download deep-summary of all 11 named runs (each "Deep verify success") into %TEMP%/judge-shards, reran proof/medians.mjs -> regenerated table vs scripts/ci-check-seconds.json EQUAL (131/131), json vs SECONDS EQUAL both directions, 0 check names without an entry, 0 stale entries.
Pass conditions: check:ci-shard green (q: [judge-ci-shard] exit=0, 6 ok, 816/815 s shards); verify.sh has one run_check call and a literal attempts 1 (diff read, no flag brings a second run back); REPORT before/after spread 177 -> 1 s, max 906 -> 816 s; REPORT line 1 is the HANDOFF; old table byte-equal to the base table (cmp); FIX-PROOF and the attempts=1 / no-.retry proof present. check:lint-watch (runs a copy of verify.sh) rerun: q: [judge-lint-watch] exit=0.
Weakened-check scan: retry removal and table refresh are both named by the brief; removing the retry makes verify stricter. No check, BOUND, timeout or workflow touched.
Nits:
P3 | CLASS=other | scripts/ci-shard.mjs:50 | VERIFY_SHARD_SECONDS=old set for a full verify turns check:ci-shard red (case 2, 1.111 x), and in CI it only works with a workflow env edit; REPORT:88-93 states both, so the switch is a planner-only lever.
P3 | CLASS=other | scripts/ci-shard.mjs:50 | the off switch has no check case, only the REPORT cmp proof (plan-old-switch.json == plan-base.json); check scripts are on the brief's REJECTED list.
P3 | CLASS=other | scripts/verify.sh:45 | the dropped `rm -f "$log.retry"` means a reused VERIFY_LOG_DIR keeps a stale <name>.log.retry from a pre-change run beside a fresh log (CI starts clean, laptop/box dirs do not).
P3 | CLASS=data-shape | reports/eff-ci-shards-retry/proof/medians.mjs:13 | medians skip the 6 attempt-2 rows (guest 450 s, mirror 233 s ...), so flaky checks lean fast; harmless now that a retry no longer adds time.
P3 | PRE-EXISTING | CLASS=paperwork | CLAUDE.md:11 | still says "A failed check is retried once"; REPORT:214 hands the wording to CoS (CLAUDE.md is not an owned file).
P3 | PRE-EXISTING | CLASS=other | scripts/check-ci-shard.ts:6 | comments say "split 4 ways" / "plan 4"; the code uses 7 (REPORT:217).
