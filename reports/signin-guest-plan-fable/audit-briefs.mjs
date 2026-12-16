// Audits every docs/cooks/signin-*.md against the brief shape (docs/PLAN-signin-guest.md section 6).
//   node reports/signin-guest-plan-fable/audit-briefs.mjs        -> the Brief audit table (markdown), exit 1 on any gap
// Read-only: it prints to stdout and changes nothing.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const dir = join(root, "docs", "cooks");
const briefs = readdirSync(dir)
  .filter((name) => /^signin-.*\.md$/.test(name))
  .sort();

const HANDOFF = ["GOAL:", "DECIDED:", "REJECTED:", "Ruled out:", "DONE MEANS:", "SOURCE:", "NEEDS TERRY:", "Context budget:", "Changes:"];
const SECTIONS = [
  "## HANDOFF",
  "## Owned files",
  "## Rule flips",
  "## Required test cases",
  "### Tests the reviewer will expect",
  "## Evidence checklist",
  "## Rules",
];
const LAST = "End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.";
/** A line or a line range in a Rule flips section: ":264", "check-guest.ts 263-281", "and 444-452". Sizes and counts ("44 px", "59 callers") are not line refs. */
const LINE_REF =
  /(?<![\w./-])(?::)?\d{2,4}(?:-\d{2,4})?(?![\w%/]| px| s\b| lines| callers| files| checks| characters| hours| a minute| runs| phones| of )/g;

const section = (text, title) => {
  const from = text.indexOf(`\n${title}\n`);
  if (from < 0) return "";
  const rest = text.slice(from + title.length + 2);
  const next = rest.search(/\n##+ /);
  return next < 0 ? rest : rest.slice(0, next);
};

const texts = new Map(briefs.map((name) => [name, readFileSync(join(dir, name), "utf8").replaceAll("\r\n", "\n")]));
/** Files a brief says it creates ("new <path>"), so a later brief may own them before they exist. */
const created = new Set(
  [...texts.values()].flatMap((text) =>
    [...section(text, "## Owned files").matchAll(/[Nn]ew ((?:src|worker|scripts)\/[\w./-]+\.\w+)/g)].map((found) => found[1]),
  ),
);

let gaps = 0;
const rows = briefs.map((name) => {
  const text = texts.get(name);
  const id = name.replace(/\.md$/, "");
  const missing = [
    ...HANDOFF.filter((label) => !new RegExp(`^${label}`, "m").test(text)),
    ...SECTIONS.filter((title) => !text.includes(`\n${title}\n`)),
    ...(text.includes(LAST) ? [] : ["last line"]),
  ];
  // A brief may name a file only to say the cook does not own it ("No package.json line", "`x` is not needed"); those are not owned.
  const owned = section(text, "## Owned files")
    .replace(/\b[Nn]o (?:new check and no )?package\.json line/g, "")
    .replace(/`[^`]+` is not needed/g, "");
  const files = [...new Set(owned.match(/(?:src|worker|scripts|functions|public)\/[\w./-]+\.\w+|package\.json/g) ?? [])];
  const absent = files.filter((file) => !existsSync(join(root, file)) && !created.has(file));
  const flips = section(text, "## Rule flips");
  const refs = flips.match(LINE_REF) ?? [];
  const pinned = [...new Set(flips.match(/check-[\w-]+\.ts/g) ?? [])];
  // check:session-end is written by cook session-end-keep-data, which is not part of this plan.
  const badPins = pinned.filter(
    (file) => !existsSync(join(root, "scripts", file)) && !created.has(`scripts/${file}`) && file !== "check-session-end.ts",
  );
  const evidence = section(text, "## Evidence checklist")
    .split("\n")
    .filter((line) => line.startsWith("|") && !/^\|\s*(Objective|-)/.test(line)).length;
  const widths = /360\/390\/768\/1024\/1280|does not apply/.test(text);
  const styling = /no gradients, glows, glassy panels or card stacks|No edit under src\//.test(text);
  const problems = [
    ...missing.map((item) => `no ${item}`),
    ...absent.map((file) => `owned file not found: ${file}`),
    ...badPins.map((file) => `pin names a missing check: ${file}`),
    ...(/fable/.test(id) ? ["id has fable"] : []),
    ...(evidence === 0 ? ["no evidence rows"] : []),
    ...(widths ? [] : ["no widths line"]),
    ...(styling ? [] : ["no styling rule"]),
    ...(pinned.length === 0 ? ["Rule flips names no check"] : []),
  ];
  gaps += problems.length;
  const changes = /^Changes: (.*)$/m.exec(text)?.[1] ?? "";
  const handoff = HANDOFF.length - missing.filter((item) => HANDOFF.includes(item)).length;
  const flipCell =
    refs.length > 0
      ? `${refs.length} line refs in ${pinned.length} check files`
      : `case names in ${pinned.length} check files (no line at 106e0cd: the check is written by an earlier cook)`;
  return `| \`docs/cooks/${name}\` | ${handoff} of 9 lines | ${changes.startsWith("none") ? "none in the product" : "stated"} | ${files.length} | ${flipCell} | ${evidence} rows | ${problems.length === 0 ? "ready" : problems.join("; ")} |`;
});

console.log("| Brief | HANDOFF | Changes | Owned files | Rule flips with file:line | Evidence | Audit |");
console.log("|---|---|---|---|---|---|---|");
for (const row of rows) console.log(row);
console.log(`\n${briefs.length} briefs, ${gaps} gaps`);
process.exit(gaps === 0 ? 0 : 1);
