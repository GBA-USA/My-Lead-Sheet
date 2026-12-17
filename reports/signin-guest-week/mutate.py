"""Bite proof for check:guest-week. Usage: python3 mutate.py <worktree> <log>

Applies each mutation alone in <worktree> (a checkout of the cook's commit), runs check:guest-week there with the
sandbox proxy vars unset, keeps the ok/FAIL lines, and puts the file back before the next one. A mutation whose text
is not found stops the run, so a stale mutation can't pass silently.
"""

import os
import subprocess
import sys

MUTATIONS = [
    ("M1", "gig ends first", "the gig's status back in stateOf for every pass", "worker/room-guest.ts",
     "const followsGig = (row: Pick<PassRow, \"claimed_at\">) => row.claimed_at === null;",
     "const followsGig = (row: Pick<PassRow, \"claimed_at\">) => row.claimed_at === null || true;"),
    ("M2", "seven days from accepting", "the claim keeps the invite's end", "worker/room-guest.ts",
     "`UPDATE guest_passes SET claimed_by = ?, claim_key = ?, claimed_at = ?, expires_at = ? WHERE pass_id = ? AND claimed_by IS NULL`",
     "`UPDATE guest_passes SET claimed_by = ?, claim_key = ?, claimed_at = ?, expires_at = max(expires_at, ?) WHERE pass_id = ? AND claimed_by IS NULL`"),
    ("M3", "seven days from accepting", "six days instead of seven", "worker/room-guest.ts",
     "export const PASS_DAYS = 7;", "export const PASS_DAYS = 6;"),
    ("M4", "not accepted", "an invite ends 7 days from making (the old default)", "worker/room-guest.ts",
     "      const ends = inviteEnd(gig.date);", "      const ends = now + 7 * DAY_MS;"),
    ("M5", "invite today", "the invite closes at the end of the gig's date in UTC, not UTC-12", "worker/room-guest.ts",
     "const INVITE_PAST_GIG_START_MS = 36 * 60 * 60 * 1000;", "const INVITE_PAST_GIG_START_MS = 24 * 60 * 60 * 1000;"),
    ("M6", "claimed before", "an old pass no longer ends with its gig", "worker/room-guest.ts",
     "const followsGig = (row: Pick<PassRow, \"claimed_at\">) => row.claimed_at === null;",
     "const followsGig = (row: Pick<PassRow, \"claimed_at\" | \"expires_at\">) => row.claimed_at === null && row.expires_at < Date.now() + 8 * DAY_MS;"),
    ("M7", "revoke on day 2", "revoke ignored once a pass is accepted", "worker/room-guest.ts",
     "  row.revoked ? \"revoked\" :", "  row.revoked && row.claimed_at === null ? \"revoked\" :"),
    ("M8", "old request", "an expiresAt more than a year out is refused again", "worker/room-guest.ts",
     "  const { name, canSeeChat, canSeeSetlists } = c.body;",
     "  const { name, canSeeChat, canSeeSetlists } = c.body;\n  if (typeof c.body.expiresAt === \"number\" && c.body.expiresAt > c.now + 366 * DAY_MS) throw new Refused(\"bad-request\");"),
    ("M9", "config", "a short GUEST_DAY_MS in worker/wrangler.jsonc", "worker/wrangler.jsonc",
     "    \"production\": {", "    \"production\": {\n      \"vars\": { \"GUEST_DAY_MS\": \"2000\" },"),
    ("M10", "panel", "the switches lose their 44 px row", "src/guest-pass.tsx",
     "const SWITCH_ROW = { display: \"flex\", alignItems: \"center\", gap: 8, minHeight: 44 } as const;",
     "const SWITCH_ROW = {} as const;"),
    ("M11", "seven days from accepting", "a repeated claim restarts the 7 days", "worker/room-guest.ts",
     "`UPDATE guest_passes SET claimed_by = ?, claim_key = ?, claimed_at = ?, expires_at = ? WHERE pass_id = ? AND claimed_by IS NULL`",
     "`UPDATE guest_passes SET claimed_by = ?, claim_key = ?, claimed_at = ?, expires_at = ? WHERE pass_id = ? AND (claimed_by IS NULL OR claimed_by = '${holder}')`"),
    ("M12", "panel", "the rows lose Accepted / Not accepted yet", "src/guest-pass.tsx",
     "<small>{pass.claimedBy ? (pass.claimedName ? `${ACCEPTED} · Held by ${pass.claimedName}` : ACCEPTED) : NOT_ACCEPTED}</small>",
     "<small>{pass.claimedName ? `Held by ${pass.claimedName}` : \"Not opened yet\"}</small>"),
]

ENV = {k: v for k, v in os.environ.items() if k.lower() not in ("https_proxy", "http_proxy", "no_proxy", "global_agent_https_proxy", "global_agent_http_proxy")}


def main():
    tree, log_path = sys.argv[1], sys.argv[2]
    only = sys.argv[3:]
    with open(log_path, "a") as log:
        for key, target, what, path, old, new in MUTATIONS:
            if only and key not in only:
                continue
            file = os.path.join(tree, path)
            text = open(file).read()
            if text.count(old) != 1:
                raise SystemExit(f"{key}: text not found once in {path}")
            open(file, "w").write(text.replace(old, new))
            try:
                run = subprocess.run(["npm", "run", "-s", "check:guest-week"], cwd=tree, env=ENV, capture_output=True, text=True, timeout=900)
                out = run.stdout + run.stderr
            except subprocess.TimeoutExpired as error:
                out = (error.stdout or b"").decode() if isinstance(error.stdout, bytes) else (error.stdout or "")
                out += "\nTIMEOUT"
            finally:
                open(file, "w").write(text)
            lines = [line[:220] for line in out.splitlines() if line.startswith(("ok ", "FAIL", "check:guest-week")) or "error TS" in line or line == "TIMEOUT"]
            red = [line for line in lines if line.startswith("FAIL")]
            hit = any(line.startswith(f"FAIL {target}") for line in red)
            log.write(f"=== {key} ({what}) target \"{target}\": {'RED' if hit else 'NOT RED'}\n")
            log.write("\n".join(lines) + "\n\n")
            log.flush()
            print(f"{key} target {target}: {'RED' if hit else 'NOT RED'} ({len(red)} FAIL)", flush=True)


main()
