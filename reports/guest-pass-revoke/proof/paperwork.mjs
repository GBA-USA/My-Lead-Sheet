// Repro for the guest-pass-revoke self-check P2 (paperwork): reports/guest-pass-revoke/REPORT.md missing at 13a6e1b.
// Usage: node paperwork.mjs <worktree>   Prints ok/FAIL lines, exit 1 on any FAIL.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const tree = process.argv[2] ?? process.cwd();
const cooks = fileURLToPath(new URL("../../../../", import.meta.url));
const slug = "guest-pass-revoke";
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok  " : "FAIL"} ${msg}`); if (!cond) failed++; };
const read = (p) => (existsSync(p) ? readFileSync(p, "utf8").replace(/\r\n/g, "\n") : "");
const dirs = (p) => (existsSync(p) ? readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : []);
const folder = join(tree, "reports", slug);

const brief = read(join(cooks, "briefs", `BRIEF-${slug}.md`));
const goal = brief.match(/^GOAL: .*$/m)?.[0] ?? "";
const doneMeans = brief.match(/^DONE MEANS: .*$/m)?.[0] ?? "";
check(goal !== "" && doneMeans !== "", "the brief's HANDOFF has GOAL and DONE MEANS lines");

const report = read(join(folder, "REPORT.md"));
check(report !== "", `reports/${slug}/REPORT.md exists`);
check(report.startsWith("## HANDOFF\n"), "REPORT.md starts with ## HANDOFF");
const handoff = report.split(/\n## (?!HANDOFF)/)[0];
check(handoff.includes(goal) && handoff.includes(doneMeans), "the HANDOFF carries the brief's GOAL and DONE MEANS lines");

const cases = ['"end line date" pure', '"end line date" in app', '"qr closes"', "revoking a different pass", '"cancel keeps"', "offline revoke failure", "stalled revoke"];
const bite = report.split(/\n## /).find((s) => s.startsWith("Bite proof")) ?? "";
for (const name of cases) {
  const row = bite.split("\n").find((l) => l.startsWith("| M") && l.includes(name)) ?? "";
  const log = row.match(/`([^`]+\.log)`/)?.[1] ?? "";
  check(row !== "" && /\| exit 1 \|/.test(row) && log !== "" && existsSync(log), `bite proof row turns ${name} red with exit 1 and an existing log (${log || "none"})`);
}
const sweep = bite.split("\n").find((l) => l.startsWith("| M") && l.includes("44 px")) ?? "";
check(sweep !== "" && existsSync(sweep.match(/`([^`]+\.log)`/)?.[1] ?? ""), "bite proof row turns the 44 px sweep red with an existing log");

const sections = [...report.matchAll(/^## (.*)$/gm)].map((m) => m[1]);
check(sections.at(-1) === "EVIDENCE", `REPORT.md ends with ## EVIDENCE (last section ${JSON.stringify(sections.at(-1))})`);
const evidence = report.split("\n## EVIDENCE\n")[1] ?? "";
check(/^\| Objective \| Proof \| PASS\/FAIL\/UNPROVEN \| Log path \|$/m.test(evidence), "EVIDENCE header is Objective | Proof | PASS/FAIL/UNPROVEN | Log path");
for (const [objective, proof] of [["QR gone after revoke", '"qr closes"'], ["revoke asks", '"cancel keeps"'], ["end date", '"end line date"']]) {
  const row = evidence.split("\n").find((l) => l.startsWith(`| ${objective} |`)) ?? "";
  const cells = row.split(" | ").map((c) => c.replace(/^\| |\s*\|$/g, "").trim());
  const log = cells[3]?.replace(/`/g, "") ?? "";
  const logText = read(log);
  check(cells.length === 4 && cells[1].includes(proof) && cells[2] === "PASS" && existsSync(log), `EVIDENCE ${objective}: PASS with an existing log (${log || "none"})`);
  check(logText.includes(`ok   ${proof}`) || logText.split("\n").some((l) => l.startsWith("ok") && l.includes(proof)), `EVIDENCE ${objective}: the log has an ok line for ${proof}`);
}

const proofLines = read(join(folder, "FIX-PROOF.txt")).split("\n");
check(/^CHECK=check:(guest-pass-revoke|send-song)$/.test(proofLines[0] ?? ""), `FIX-PROOF.txt line 1 is CHECK=check:guest-pass-revoke (self-fix 1) or check:send-song (CI fix round) (is ${JSON.stringify(proofLines[0])})`);
check(/^CLASS=(state-machine|layout-width|origin-host|stale-ui|data-shape|paperwork|other)$/.test(proofLines[1] ?? ""), "FIX-PROOF.txt line 2 is CLASS=<one tag>");
check(/^WHY=\S.{20,}$/.test(proofLines[2] ?? ""), "FIX-PROOF.txt line 3 is WHY=<one sentence>");

const landed = [...read(join(cooks, "EDGE-CASES.md")).matchAll(/^\| EC-(\d+) /gm)].map((m) => Number(m[1]));
const pendingFiles = [
  ...dirs(join(cooks, "reports")).filter((d) => d !== slug).map((d) => join(cooks, "reports", d, "EDGE-CASES-row.md")),
  ...dirs(cooks).filter((d) => d.startsWith("wt-")).flatMap((w) =>
    dirs(join(cooks, w, "reports")).filter((d) => d !== slug).map((d) => join(cooks, w, "reports", d, "EDGE-CASES-row.md"))),
];
const pending = pendingFiles.flatMap((f) => [...read(f).matchAll(/\bEC-(\d+)\b/g)].map((m) => Number(m[1])));
const next = Math.max(...landed, ...pending) + 1;
const rowFile = read(join(folder, "EDGE-CASES-row.md"));
const rows = rowFile.split("\n").filter((l) => /^\| EC-\d+ \|/.test(l));
check(rows.length >= 1, `reports/${slug}/EDGE-CASES-row.md holds at least one EC row (found ${rows.length})`);
const fresh = [];
for (const row of rows) {
  const cells = row.split(/ \| /).map((c) => c.replace(/^\| |\s*\|$/g, "").trim());
  check(cells.length === 5 && cells.every((c) => c.length > 0), `${cells[0]} fills all 5 columns (found ${cells.length})`);
  const id = Number((cells[0] ?? "").slice(3));
  if (landed.includes(id)) continue;
  check(id === next + fresh.length, `the new row id ${cells[0]} is the next free id EC-${next + fresh.length}`);
  fresh.push(cells[0]);
  check(handoff.includes(cells[0]) && handoff.includes("EDGE-CASES-row.md"), `the HANDOFF names ${cells[0]} and the row file`);
}

console.log(failed ? `${failed} FAIL` : "all ok");
process.exit(failed ? 1 : 0);
