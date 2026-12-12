// Row check for self-check fix pass 1 (P2 CLASS=paperwork): the flake fix (19dc253 + e3cc81e) must carry a
// ready-to-paste EDGE-CASES row in reports/flaky-lyric-edit/EDGE-CASES-row.md.
// Usage: node edge-row.mjs [worktree] [cooks-dir]   Prints ok/FAIL lines, exit 1 on any FAIL.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const tree = resolve(process.argv[2] ?? process.cwd());
const cooks = resolve(process.argv[3] ?? join(tree, ".."));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok  " : "FAIL"} ${msg}`); if (!cond) failed++; };
const read = (p) => (existsSync(p) ? readFileSync(p, "utf8").replace(/\r\n/g, "\n") : "");
const dirs = (p) => (existsSync(p) ? readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join(p, d.name)) : []);
const idsIn = (text) => [...text.matchAll(/^\| EC-(\d+) \|/gm)].map((m) => Number(m[1]));

const folder = join(tree, "reports", "flaky-lyric-edit");
const ownRowPath = join(folder, "EDGE-CASES-row.md");

// Claimed ids: rows pasted in cooks/EDGE-CASES.md plus rows pending in every other reports/*/EDGE-CASES-row.md.
const pasted = idsIn(read(join(cooks, "EDGE-CASES.md")));
check(pasted.length > 0, `cooks/EDGE-CASES.md lists EC rows (last EC-${Math.max(...pasted)})`);
const reportRoots = [join(cooks, "reports"), ...dirs(cooks).filter((d) => /[\\/]wt-mls-[^\\/]+$/.test(d)).map((d) => join(d, "reports"))];
const pendingFiles = reportRoots.flatMap(dirs).map((d) => join(d, "EDGE-CASES-row.md")).filter((p) => existsSync(p) && resolve(p) !== ownRowPath);
const pending = pendingFiles.flatMap((p) => idsIn(read(p)));
const next = Math.max(...pasted, ...pending) + 1;
console.log(`     ${pendingFiles.length} pending row files claim up to EC-${Math.max(...pending)}; next free EC-${next}`);

const rowFile = read(ownRowPath);
check(rowFile !== "", "reports/flaky-lyric-edit/EDGE-CASES-row.md exists in the branch");
const rows = rowFile.split("\n").filter((l) => /^\| EC-\d+ \|/.test(l));
check(rows.length === 1, `the row file holds exactly one EC row (found ${rows.length})`);
const row = rows[0] ?? "";
const cells = row.split(/ \| /).map((c) => c.replace(/^\| |\s*\|$/g, "").trim());
check(cells.length === 5 && cells.every((c) => c.length > 0), `the row fills all 5 columns (found ${cells.length})`);
const id = Number((cells[0] ?? "").slice(3));
check(id === next || pasted.includes(id), `the row id EC-${id || "?"} is the next free id EC-${next} (or already pasted)`);

const [, edge = "", where = "", test = "", trigger = ""] = cells;
check(/triggerSync/.test(edge) && /leadSheetsBackupV2\.at/.test(edge) && /backup\.ts:431/.test(edge), "Edge case names triggerSync, leadSheetsBackupV2.at and backup.ts:431");
check(/scrollTop/.test(edge) && /poll/.test(edge), "Edge case names the L1 scrollTop poll");
for (const word of ["48926490400", "48711814874", "56e0800", "had 1 versions, want 2"]) check(where.includes(word), `Where it bit names ${word}`);
check(/check:lyric-edit/.test(test) && /L1\b/.test(test) && /L13\b/.test(test), "Test names check:lyric-edit L1 and L13");
check(/src\/backup\.ts/.test(trigger) && /triggerSync/.test(trigger), "Trigger names src/backup.ts and triggerSync");

const report = read(join(folder, "REPORT.md"));
check(report.startsWith("## HANDOFF"), "REPORT.md starts with HANDOFF");
const handoff = report.split(/\n## /)[0];
check(handoff.includes(`EC-${id}`) && handoff.includes("EDGE-CASES-row.md"), "the HANDOFF names the row id and the row file");
check(row !== "" && report.includes(row),"REPORT.md carries the same row byte for byte");
check(read(join(folder, "FIX-PROOF.txt")).startsWith("CHECK="), "FIX-PROOF.txt sits beside REPORT.md");

console.log(failed ? `${failed} FAIL` : "all ok");
process.exit(failed ? 1 : 0);
