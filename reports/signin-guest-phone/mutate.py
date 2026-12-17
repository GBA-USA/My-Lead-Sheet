"""Bite proof for check:guest-no-account: each mutation is applied to HEAD, the check runs once, the file is restored.
Run from the repo root: python3 reports/signin-guest-phone/mutate.py <runner> <log dir>. The runner runs one named check
into a log (the proxy variables unset, as every check in this report)."""
import subprocess, sys

MUTATIONS = {
    "M1": ("src/App.tsx", 'if (!account && readPayload(invite.code)?.kind !== "guest") return setAccountOpen(true);', "if (!account) return setAccountOpen(true);",
           "restore the !account branch for guest codes (the sign-in screen opens first)"),
    "M2": ("src/App.tsx", "useGigStage({ me: onStage ? gigMe : me,", "useGigStage({ me: onStage ? (owner ?? null) : me,",
           "the gig stage keeps no guest id, so no pack is read from the phone"),
    "M3": ("src/guest-pass.tsx", "{ code, claimKey: guestPhone().claimKey }", "{ code, claimKey: crypto.randomUUID().replace(/-/g, \"\").slice(0, 22) }",
           "a new claim key on every Join"),
    "M4": ("src/App.tsx", 'guestHome = guest.me !== null && parsed.name !== "gig"', 'guestHome = guest.me !== null && parsed.name === "missing"',
           "the four tab addresses keep their screens on a guest phone"),
    "M5": ("src/guest-phone.ts", "  if (phone && leaving.length > 0) write({ ...phone, passes: phone.passes.filter((pass) => !leaving.includes(pass)) });", "",
           "a pass that is over keeps its record on the phone"),
    "M6": ("src/App.tsx", "guest = useGuestPhone(owner === null)", "guest = useGuestPhone(true)",
           "the guest home shows over an account on a shared phone"),
    "M7": ("src/guest-home.tsx", 'className="account-primary guest-home-open"', 'className="guest-home-open"',
           "Open gig loses its 44 px button"),
}

runner, logs = sys.argv[1], sys.argv[2]
for name, (path, old, new, what) in MUTATIONS.items():
    if len(sys.argv) > 3 and name not in sys.argv[3:]:
        continue
    text = open(path).read()
    assert text.count(old) == 1, f"{name}: the site is not in {path} exactly once"
    open(path, "w").write(text.replace(old, new))
    try:
        subprocess.run([runner, "check:guest-no-account", f"{logs}/{name}.log"], check=False)
    finally:
        subprocess.run(["git", "checkout", "--", path], check=True)
    out = open(f"{logs}/{name}.log").read().splitlines()
    print(name, what, "->", [line[:60] for line in out if line.startswith("FAIL")], flush=True)
