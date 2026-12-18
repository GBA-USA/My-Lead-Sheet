"""Bite proof for check:guest-reminders: each mutation must turn its named case red.

Run from the worktree root on a clean tree: python reports/signin-guest-reminders/bite-mutations.py <log-dir> [mutation ...]
(with names, only those mutations run)
Each mutation is one exact string replacement in a product file; the file is put back with `git checkout HEAD --`
after the run, and the script stops if the replacement text is missing or the tree is not clean at the end.
"""
import subprocess
import sys
from pathlib import Path

LOGS = Path(sys.argv[1])
LOGS.mkdir(parents=True, exist_ok=True)

MUTATIONS = [
    ("one-hour-threshold-30m", "one hour", "src/guest-phone.ts",
     "export const ONE_HOUR_MS = 60 * 60 * 1000;", "export const ONE_HOUR_MS = 30 * 60 * 1000;"),
    ("one-day-threshold-23h", "one day", "src/guest-phone.ts",
     "export const ONE_DAY_MS = 24 * ONE_HOUR_MS;", "export const ONE_DAY_MS = 23 * 60 * 60 * 1000;"),
    ("no-threshold-timer", "while open", "src/guest-phone.ts",
     "const stopTimer = atThreshold(next, look);", "const stopTimer = atThreshold(null, look);"),
    ("bar-inside-the-chart-scroll", "on stage", "src/gig-view.tsx",
     "parent.insertBefore(bar, scroll);", "scroll.prepend(bar);"),
    ("dismiss-not-stored", "dismissed", "src/guest-phone.ts",
     "if (updated) write({ ...phone, passes });", "if (updated) changed();"),
    ("no-time-up-line", "seven days up", "src/guest-phone.ts",
     "return held && ended.length > 0 && ended.length === held.passes.length ? REMINDER_MESSAGES.ended(ended[ended.length - 1].bandName) : null;",
     "return null;"),
    ("reminder-asks-the-server", "no signal", "src/guest-phone.ts",
     "    if (ending) look();", "    fetch(\"/api/guest/reminder\").catch(() => {});\n    if (ending) look();"),
    ("broken-end-not-guarded", "broken end", "src/guest-phone.ts",
     "  typeof value.expiresAt === \"number\" &&\n  Number.isFinite(value.expiresAt) &&\n", ""),
    ("close-button-32px", "screens", "src/account.css",
     "  width: 44px;\n  height: 44px;\n  min-width: 44px;\n  min-height: 44px;\n  padding: 0;",
     "  width: 32px;\n  height: 32px;\n  padding: 0;"),
]

# The broken-end mutation also drops reminderFor's own guard, so a string end reaches the reminder maths.
EXTRA = {
    "broken-end-not-guarded": ("src/guest-phone.ts",
                               "  if (!pass || typeof pass.expiresAt !== \"number\" || !Number.isFinite(pass.expiresAt)) return null;",
                               "  if (!pass) return null;"),
}

ONLY = set(sys.argv[2:])
rows = []
for name, case, path, old, new in MUTATIONS:
    if ONLY and name not in ONLY:
        continue
    edits = [(path, old, new)] + ([EXTRA[name]] if name in EXTRA else [])
    for file, before, after in edits:
        text = Path(file).read_text(encoding="utf-8")
        if text.count(before) != 1:
            sys.exit(f"{name}: expected exactly one match in {file}")
        Path(file).write_text(text.replace(before, after), encoding="utf-8", newline="")
    log = LOGS / f"bite-{name}.log"
    try:
        run = subprocess.run("npm run check:guest-reminders", shell=True, capture_output=True, text=True, encoding="utf-8", errors="replace")
        log.write_text(run.stdout + run.stderr, encoding="utf-8")
    finally:
        subprocess.run(["git", "checkout", "HEAD", "--", *{file for file, _, _ in edits}], check=True)
    lines = (run.stdout or "").splitlines()
    red = any(line.startswith(f"FAIL {case}:") for line in lines)
    fails = [line.split(":")[0][5:] for line in lines if line.startswith("FAIL ") and ":" in line]
    rows.append((name, case, "RED" if red else "STILL GREEN", run.returncode, ", ".join(fails), log.name))
    print(f"{name}: case {case!r} {'RED' if red else 'STILL GREEN'} (exit {run.returncode}; failed: {', '.join(fails)})", flush=True)

dirty = subprocess.run(["git", "status", "--porcelain", "--untracked-files=no"], capture_output=True, text=True).stdout.strip()
print("tree clean" if not dirty else f"TREE NOT CLEAN:\n{dirty}")
print("all bit" if all(row[2] == "RED" for row in rows) else "SOME MUTATION DID NOT BITE")
sys.exit(0 if all(row[2] == "RED" for row in rows) and not dirty else 1)
