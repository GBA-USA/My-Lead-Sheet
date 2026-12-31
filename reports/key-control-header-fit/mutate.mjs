// Breaks the fixed header seven ways, one at a time, in a scratch worktree, and expects the named case to turn red each time.
// Usage: node mutate.mjs <scratch worktree at the commit under test>. It refuses this worktree and restores each file.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const tree = resolve(process.argv[2]);
if (tree === resolve(dirname(fileURLToPath(import.meta.url)), "../..")) throw new Error("give a scratch worktree");
const CSS = "src/live-key-control.css";
const MUTANTS = [
  ["over-budget: the button has a row of its own", CSS, "    grid-area: 1 / 3;", "    grid-area: 4 / 1 / 5 / 6;", "fit-360,fit-390"],
  ["overlap: the button slides under End", CSS, "    grid-area: 1 / 3;", "    grid-area: 1 / 3;\n    margin-right: -30px;", "fit-360,fit-390"],
  ["clipped: the button is too narrow for its words", CSS, "    padding: 0 6px;", "    padding: 0 6px;\n    width: 60px;\n    overflow: hidden;", "fit-360,fit-390"],
  ["small: the button is under 44 px", CSS, "  height: 44px;", "  height: 36px;", "fit-360,fit-768"],
  ["panel: Down and Up open over the switch", "src/live-key-control.tsx", `pill.current!.closest(".song-chrome-bar")!`, "pill.current!", "fit-360,fit-768"],
  ["locked-tap: the key's name no longer takes its own tap", "src/stage-bar.tsx", " onClick={locked ? ignore : undefined}", "", "locked"],
  ["member: the band's key line grows", "src/live-chord-mode-switch.css", "    line-height: 16px;", "    line-height: 20px;", "member"],
];
const run = (args, env) => spawnSync(process.execPath, args, { cwd: tree, encoding: "utf8", env: { ...process.env, ...env } });
let missed = 0;
for (const [name, file, from, to, cases] of [["unbroken", CSS, "", "", "fit,member,locked"], ...MUTANTS]) {
  const path = join(tree, file);
  const was = readFileSync(path, "utf8");
  const text = was.replaceAll("\r\n", "\n");
  if (from && text.split(from).length !== 2) throw new Error(`${name}: its text is there ${text.split(from).length - 1} times`);
  try {
    writeFileSync(path, from ? text.replace(from, () => to) : was);
    const build = run(["node_modules/vite/bin/vite.js", "build"]);
    if (build.status !== 0) throw new Error(`${name}: the build failed\n${build.stderr}`);
    const out = run(["--experimental-strip-types", "scripts/check-key-control-findable.ts"], { ONLY: cases });
    const red = [...out.stdout.matchAll(/^FAIL ([\w-]+)/gm)].map((m) => m[1]);
    const right = from ? cases.split(",").every((want) => red.includes(want)) : out.status === 0;
    if (!right) missed += 1;
    console.log(`${right ? "ok  " : "FAIL"} ${name}: exit ${out.status}, red: ${red.join(", ") || "none"}`);
    for (const why of out.stdout.match(/^\+ +'.*|^\d+ !== \d+$|not within.*?s /gm)?.slice(0, 4) ?? []) console.log(`       ${why.trim()}`);
  } finally {
    writeFileSync(path, was);
  }
}
console.log(missed ? `FAIL ${missed} not as expected` : `ok   ${MUTANTS.length} of ${MUTANTS.length} mutants red`);
process.exit(missed ? 1 : 0);
