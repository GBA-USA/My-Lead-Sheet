# Proposed EDGE-CASES.md row for flaky-settings-panel

Written by the flaky-settings-panel cook on 2026-12-12 (laptop, test-only fix). The fix round cannot write
cooks/EDGE-CASES.md (path jail), so the CoS should paste this after the last row and give it the next free id
(EC-146 at the time of writing: EDGE-CASES.md ends at EC-142, and EC-143 to EC-145 are pending in
reports/*/EDGE-CASES-row.md).

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|----|-----------|--------------|----------------------|----------------------------------------|
| EC-146 | A check clicks an app button by script (`el.click()`) while the app holds it `disabled` (src/account.tsx `disabled={busy}`). A click on a disabled button is dropped without an error, so the check waits out its timer on the wrong reason, and the sheet it left open covers the next cases' tap targets, so one flake turns into three red lines. | check:settings-panel P9 "timed out waiting for signed out", then P3 and P11 (signed in) "the Settings door ... is covered", CI Deep verify shard 2 on 0b60062 (Dec 10) and 3c63f18 (Dec 12), green on rerun | check:settings-panel P9: the Sign out click waits (bounded 15 s) for the button to show and be enabled, checked in the same turn as the click; a timeout names the sheet's data-step and the button's disabled state; a click that was enabled and ignored says REAL-RACE; a `finally` closes the account sheet so P3 and P11 never inherit it. Proven by reports/flaky-settings-panel/mutate.mjs (busy2s red at base and green at head, stuck, swallow). | Any check that clicks by script, or opens a sheet or dialog mid-case: wait for the control to be enabled in the same evaluate as the click, and close what the case opened in a `finally`. |
