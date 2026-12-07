# Per-cook paperwork

As of 2026-12-07 (Terry yes), each cook writes its paperwork here instead of at the repo root, so two cooks no longer conflict on the same `REPORT.md` or `FIX-PROOF.txt`.

- Path: `reports/<slug>/REPORT.md` and `reports/<slug>/FIX-PROOF.txt`.
- `<slug>` is the cook branch name without the `cook/` prefix. Branch `cook/check-trim-1` uses `reports/check-trim-1/`.
- Readers look in this folder first, then at the repo-root files, so in-flight PRs that still write at the root keep working.
- Laptop off switch: `state\report-folders.DISABLED`. While that file exists, writers and readers go back to the repo root. Delete the file to turn the feature back on.
- Do not put other artifacts here. Laptop-only copies (for example `cooks\reports\REPORT-<cook>.md` on the machine, or a CoS hand-finish file under `cooks/reports/` in this repo) stay where they are.
