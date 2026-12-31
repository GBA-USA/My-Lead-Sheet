// Breaks the key line's room one way at a time and runs the cases that guard it, which must go red.
// Run it in a scratch copy of the repo: node reports/key-control-header-fit-scroll/mutate.mjs [start of a name]
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const CSS = "src/live-key-control.css";
const MUTANTS = [
  ["blank-line-back", CSS, "    justify-items: start;\n", "    justify-items: start;\n    min-height: 2.8em;\n", ["H8", "no-blank-line"]],
  ["no-room-kept", CSS, "content: attr(data-longest);", 'content: "";', ["steady", "no-blank-line"]],
  ["first-key-only", "src/sheet.tsx", "{ length: 12 }", "{ length: 2 }", ["no-blank-line"]],
];
const run = (script, env) => spawnSync(process.execPath, ["--experimental-strip-types", script], { env: { ...process.env, ...env }, encoding: "utf8" });
let survived = 0;
for (const [name, file, from, to, cases] of MUTANTS.filter(([name]) => name.startsWith(process.argv[2] ?? ""))) {
  const was = readFileSync(file, "utf8");
  const text = was.replaceAll("\r\n", "\n");
  if (text.split(from).length !== 2) throw new Error(`${name}: its line is not in ${file} once`);
  writeFileSync(file, text.replace(from, () => to));
  try {
    const own = cases.filter((each) => each !== "H8");
    const out = [run("scripts/check-key-control-findable.ts", { ONLY: own.join() }), ...(cases.includes("H8") ? [run("scripts/check-gig-corners.ts", { CHECK_GIG_CORNERS_ONLY: "H8" })] : [])].map((each) => each.stdout).join("\n");
    const lines = out.split("\n").filter((line) => /^\s*(ok|FAIL)/.test(line));
    const red = cases.every((each) => lines.some((line) => line.startsWith(`FAIL ${each}`)));
    if (!red) survived += 1;
    console.log(`${red ? "caught  " : "SURVIVED"} ${name} (${cases.join(", ")})\n${lines.map((line) => `    ${line.trim().slice(0, 220)}`).join("\n")}`);
  } finally {
    writeFileSync(file, was);
  }
}
process.exit(survived ? 1 : 0);
