// Fix-round proof for PR #297 findings 1, 3 and 4: every check the PR re-pinned is logged under Rule flips,
// unnamed ones carry a REPIN-NEEDED line, the narrowed coverage is back, and REPORT.md + EDGE-CASES-row.md exist.
// Usage (from the worktree): node reports/band-creator-gates/proof/repin-coverage.mjs [rev]
// With a rev every file is read from that commit; without one, from the working tree. Exit 1 on any FAIL.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const BASE = "6dfd644";
const rev = process.argv[2] ?? null;
const NAMED = new Set([
  "bands", "hold-members", "removed-member-code", "e2e-walks", "band-library", "abuse-hardening", "chordpro-worker",
  "gig-plan-record", "gig-songs", "import-setlist", "share-revoke", "ux-plan-gig-route", "member-confirms", "join-links",
]);

const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const read = (path) => {
  try {
    return (rev ? git("show", `${rev}:${path}`) : existsSync(path) ? readFileSync(path, "utf8") : "").replace(/\r\n/g, "\n");
  } catch {
    return "";
  }
};
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok  " : "FAIL"} ${msg}`); if (!cond) failed++; };

const changed = git("diff", "--name-only", BASE, ...(rev ? [rev] : []), "--", "scripts")
  .split("\n")
  .map((line) => line.trim().match(/^scripts\/(?:check-)?(.+)\.ts$/)?.[1])
  .filter((name) => name && name !== "band-creator-gates");
console.log(`     ${changed.length} re-pinned scripts since ${BASE} at ${rev ?? "the working tree"}`);

const report = read("reports/band-creator-gates/REPORT.md");
check(report.startsWith("## HANDOFF\nGOAL: Only the person who created a band"), "REPORT.md starts with the brief's HANDOFF");
const flips = report.split("\n## Rule flips\n")[1]?.split("\n## Bite proofs\n")[0] ?? "";
check(flips !== "", "REPORT.md has a Rule flips section before Bite proofs");
for (const name of changed) {
  const file = name === "gig-dates" ? "gig-dates.ts" : `check-${name}.ts`;
  check(new RegExp(`^\\| [^|]*${file.replace(".", "\\.")}`, "m").test(flips), `Rule flips logs ${file}`);
  if (!NAMED.has(name) && name !== "gig-dates") check(new RegExp(`^REPIN-NEEDED check:${name}:\\d+ \\S`, "m").test(flips), `REPIN-NEEDED line for unnamed check:${name}`);
}
check(/^REPIN-NEEDED check:gig-plan-record:\d+ /m.test(flips), "REPIN-NEEDED line for the year-boundary change in check:gig-plan-record");
const evidence = report.split("\n## EVIDENCE\n")[1] ?? "";
check(evidence.startsWith("\n| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |"), "REPORT.md ends with the EVIDENCE table");
check(evidence.split("\n").filter((l) => l.startsWith("| ") && !l.startsWith("| Objective")).every((l) => /\| (PASS|FAIL|UNPROVEN) \|/.test(l)), "every EVIDENCE row has a PASS/FAIL/UNPROVEN cell");
check(!/^#/m.test(evidence), "nothing follows the EVIDENCE table");

const edge = read("reports/band-creator-gates/EDGE-CASES-row.md");
check(edge.includes("| Area | Edge case | Behavior | Covered by |"), "EDGE-CASES-row.md has the row table");
check(/^\| Band creator gates \|.*created none.*case 10 \|$/m.test(edge), "an EDGE row covers the member who created no band (case 10)");

const hold = read("scripts/check-hold-members.ts");
check(hold.includes(`"demoted on another phone: the creator's share sheet still opens in the Invite tap with a live link"`), "hold-members: Invite share sheet opens inside the tap for the demoted creator");
check(hold.includes(`"demoted on another phone: the creator's Show as QR Share link still opens in the tap and the QR stays"`), "hold-members: Show as QR Share link opens inside the tap for the demoted creator");
const shared = read("scripts/check-shared-setlists.ts");
check(shared.includes(`waitShared(["Owl Set", "Bay Set", "Cove Set"]`), "shared-setlists: Bea sees a third, creator-shared Tides setlist");
check(shared.includes(`=== "Bay Set|Cove Set"`), "shared-setlists: one band-name search returns two setlists");

console.log(failed ? `${failed} FAIL` : "all ok");
process.exit(failed ? 1 : 0);
