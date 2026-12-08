// Row check for the PR #192 verify finding (P2 CLASS=paperwork): EDGE-CASES.md has no row for refactor-styles-split.
// Usage: node edge-row.mjs [tree] [edge-cases.md]
//   tree defaults to this worktree, edge-cases.md to <tree>/../EDGE-CASES.md (cooks/EDGE-CASES.md).
// Part A: the branch carries a paste-ready row with the next free id. Part B: the row is in EDGE-CASES.md.
// Prints ok/FAIL lines, exit 1 on any FAIL.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const tree = resolve(process.argv[2] ?? fileURLToPath(new URL("../../../", import.meta.url)));
const edgePath = resolve(process.argv[3] ?? join(tree, "..", "EDGE-CASES.md"));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok  " : "FAIL"} ${msg}`); if (!cond) failed++; };
const read = (p) => (existsSync(p) ? readFileSync(p, "utf8").replace(/\r\n/g, "\n") : "");
const isRow = (l) => /^\| EC-\d+ \|/.test(l);
const cellsOf = (row) => row.replace(/^\| /, "").replace(/ \|$/, "").split(" | ").map((c) => c.trim());

const edge = read(edgePath);
const edgeRows = edge.split("\n").filter(isRow);
const ids = edgeRows.map((l) => Number(l.match(/^\| EC-(\d+)/)[1]));
check(ids.length > 0, `${edgePath} lists EC rows (last EC-${ids.length ? Math.max(...ids) : "?"})`);
const ours = edgeRows.find((l) => l.includes("styles-split") && l.includes(".song-list,"));
const nextNum = ours ? Number(ours.match(/^\| EC-(\d+)/)[1]) : Math.max(...ids) + 1;
const next = `EC-${String(nextNum).padStart(2, "0")}`;

// Part A: the branch.
const folder = join(tree, "reports", "refactor-styles-split");
const rows = read(join(folder, "EDGE-CASES-rows.md")).split("\n").filter(isRow);
check(rows.length === 1, `A reports/refactor-styles-split/EDGE-CASES-rows.md holds exactly one EC row with a numeric id (found ${rows.length})`);
const row = rows[0] ?? "";
const cells = cellsOf(row);
check(cells.length === 5 && cells.every((c) => c.length > 0), `A the row fills all 5 columns (found ${row ? cells.length : 0})`);
check(cells[0] === next, `A the row id ${cells[0] || "(none)"} is ${next}, the next free id`);
for (const word of ["#192", "styles-split", ".song-list,", ".setlists {", "check:styles-text"]) {
  check(row.includes(word), `A the row names ${word}`);
}
check(/S11/.test(cells[3] ?? ""), "A the Test column names a registered case (check:styles-text S11), not a one-off log");
const report = read(join(folder, "REPORT.md"));
check(report.startsWith("## HANDOFF"), "A REPORT.md starts with HANDOFF");
const handoff = report.split(/\n## /)[0];
check(row !== "" && handoff.includes(cells[0]) && handoff.includes("EDGE-CASES-rows.md"), "A the HANDOFF names the row id and the row file");
check(row !== "" && report.includes(row), "A REPORT.md carries the same row byte for byte");
check(/^CHECK=\S+\nCLASS=\S+\nWHY=.+/.test(read(join(folder, "FIX-PROOF.txt"))), "A FIX-PROOF.txt opens with the CHECK=, CLASS=, WHY= lines");

// Part B: EDGE-CASES.md itself (the CoS paste).
check(ours !== undefined, `B ${edgePath} has the styles-split row (.song-list, over .setlists {)`);
check(ours === undefined || ours === row, "B the pasted row equals the branch row byte for byte");

console.log(failed ? `${failed} FAIL` : "all ok");
process.exit(failed ? 1 : 0);
